"""Rotate through employer career boards with polite pacing (ATS APIs + RSS)."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from sqlalchemy.orm import Session

from app.integrations.ashby import AshbyAdapter
from app.integrations.greenhouse import GreenhouseAdapter
from app.integrations.lever import LeverAdapter
from app.integrations.rss_feeds import RssFeedAdapter
from app.integrations.smartrecruiters import SmartRecruitersAdapter
from app.integrations.workday import WorkdayAdapter
from app.models.employer import EmployerBoard
from app.models.job import Job
from app.services import job_service
from app.services.employer_catalog import sync_employer_catalog
from app.services.extraction import extract_job_fields
from app.services.quality_control import apply_qc_to_job
from app.services.posting_status import check_posting_active_http
from app.services.profile_service import get_or_create_profile
from app.utils.experience_gate import is_junior_experience_job
from app.utils.india_locations import is_india_eligible_job


BATCH_DEFAULT = 25
# Public ATS job-board APIs only list open postings, so presence there is the live check.
ATS_API_TYPES = {"greenhouse", "lever", "ashby", "workday", "smartrecruiters"}
# Sources whose listing lacks the JD; adapters fetch details for unseen postings only.
DETAIL_TYPES = {"workday", "smartrecruiters"}
DETAILED_IDS_KEEP = 5000
# Bump to re-fetch details for already-seen postings after a parser change.
DETAIL_VERSION = 2
BOARD_GAP_SECONDS = 0.3
FETCH_CONCURRENCY = 4


async def crawl_employer_batch(
    db: Session,
    *,
    batch_size: int = BATCH_DEFAULT,
    query: str = "",
    region: Optional[str] = None,
    ats_type: Optional[str] = None,
) -> dict[str, Any]:
    if db.query(EmployerBoard).count() == 0:
        sync_employer_catalog(db)

    q = db.query(EmployerBoard).filter(EmployerBoard.enabled.is_(True))
    if region:
        q = q.filter(EmployerBoard.region_hint.ilike(f"%{region}%"))
    if ats_type:
        q = q.filter(EmployerBoard.ats_type == ats_type)

    # Prefer never-crawled, then oldest crawl
    boards = (
        q.order_by(
            EmployerBoard.last_crawled_at.asc().nullsfirst(),
            EmployerBoard.crawl_priority.asc(),
        )
        .limit(batch_size)
        .all()
    )

    profile = get_or_create_profile(db)
    created = 0
    updated = 0
    errors: list[str] = []
    per_board: list[dict[str, Any]] = []

    sem = asyncio.Semaphore(FETCH_CONCURRENCY)
    skip_ids = {b.id: _skip_detail_ids(db, b) for b in boards if b.ats_type in DETAIL_TYPES}

    async def fetch(board: EmployerBoard) -> list[dict] | Exception:
        async with sem:
            try:
                return await _fetch_board(
                    board, query=query, limit=2000, skip_detail_ids=skip_ids.get(board.id)
                )
            except Exception as exc:  # noqa: BLE001
                return exc

    fetched = await asyncio.gather(*(fetch(b) for b in boards))

    for board, records in zip(boards, fetched):
        try:
            if isinstance(records, Exception):
                raise records
            if not query and records:
                _expire_missing(db, board, records)
            if board.ats_type in DETAIL_TYPES:
                _remember_detailed(board, records)
                records = [r for r in records if not r.get("_listing_only")]
            # India-only ingest (no Remote-US / bare worldwide remote)
            india_records = [
                r
                for r in records
                if is_india_eligible_job(
                    str(r.get("location") or ""),
                    str(r.get("description_text") or ""),
                    str(r.get("work_mode") or ""),
                )
                and is_junior_experience_job(
                    str(r.get("job_title") or ""),
                    str(r.get("description_text") or ""),
                    r.get("experience_min"),
                    r.get("experience_max"),
                )
            ]
            # Prefer India hits; if board has none, skip (don't flood with US-only)
            records = india_records
            board_created = 0
            board_updated = 0
            inactive_skipped = 0
            for raw in records[:50]:
                raw["company_name"] = raw.get("company_name") or board.company_name
                # Ensure absolute listing URL
                url = str(raw.get("canonical_url") or "").strip()
                if url and not url.startswith(("http://", "https://")):
                    url = f"https://{url.lstrip('/')}"
                    raw["canonical_url"] = url
                if board.ats_type in ATS_API_TYPES:
                    raw.setdefault("source_metadata", {})
                    raw["source_metadata"]["active_check"] = {
                        "active": True,
                        "reason": "listed_on_ats_api",
                        "method": "ats_api",
                    }
                elif url:
                    alive = await check_posting_active_http(url)
                    raw.setdefault("source_metadata", {})
                    raw["source_metadata"]["active_check"] = alive
                    if not alive.get("active"):
                        inactive_skipped += 1
                        continue
                raw.setdefault("source_metadata", {})
                raw["source_metadata"]["employer_board_id"] = str(board.id)
                raw["source_metadata"]["ats_type"] = board.ats_type
                normalized_ingest = job_service._ingest_records(db, profile, [raw])  # noqa: SLF001
                board_created += normalized_ingest["created"]
                board_updated += normalized_ingest["updated"]
                for job in normalized_ingest["jobs"]:
                    _enrich_and_qc(db, job, board.id, active_check=raw["source_metadata"].get("active_check"))
            if inactive_skipped:
                per_board_note = f"skipped_inactive={inactive_skipped}"
            else:
                per_board_note = ""

            created += board_created
            updated += board_updated
            board.last_crawled_at = datetime.now(timezone.utc)
            board.jobs_found_last_run = board_created + board_updated
            board.last_status = "ok" if (board_created + board_updated) else "empty"
            board.last_error = ""
            entry = {
                "company": board.company_name,
                "ats": board.ats_type,
                "created": board_created,
                "updated": board_updated,
                "status": board.last_status,
                "skipped_inactive": inactive_skipped,
            }
            if per_board_note:
                entry["note"] = per_board_note
            per_board.append(entry)
        except Exception as exc:  # noqa: BLE001
            board.last_crawled_at = datetime.now(timezone.utc)
            board.last_status = "error"
            board.last_error = str(exc)[:400]
            board.jobs_found_last_run = 0
            errors.append(f"{board.company_name}: {exc}")
            per_board.append(
                {
                    "company": board.company_name,
                    "ats": board.ats_type,
                    "created": 0,
                    "updated": 0,
                    "status": "error",
                    "error": str(exc)[:200],
                }
            )
        db.commit()

    # Queue Playwright verify tasks for the local worker (HTTP already filtered inactive).
    verify_queued = 0
    try:
        from app.services import agent_service

        verify_tasks = agent_service.create_verify_tasks(
            db, limit=min(120, max(created + updated, 40))
        )
        verify_queued = len(verify_tasks)
    except Exception:  # noqa: BLE001
        verify_queued = 0

    return {
        "boards_crawled": len(boards),
        "created": created,
        "updated": updated,
        "errors": errors[:20],
        "per_board": per_board,
        "verify_tasks_queued": verify_queued,
        "message": (
            f"Crawled {len(boards)} employer boards"
            + (f"; queued {verify_queued} Playwright verify tasks" if verify_queued else "")
        ),
    }


async def crawl_employer_continuous(
    db: Session,
    *,
    batch_size: int = 100,
    max_boards: int = 500,
    query: str = "",
    region: Optional[str] = None,
    ats_type: Optional[str] = None,
) -> dict[str, Any]:
    """Run crawl batches back-to-back until max_boards or a batch returns empty."""
    total_boards = 0
    total_created = 0
    total_updated = 0
    total_verify = 0
    all_errors: list[str] = []
    batches = 0
    while total_boards < max_boards:
        remaining = max_boards - total_boards
        size = min(batch_size, remaining)
        result = await crawl_employer_batch(
            db,
            batch_size=size,
            query=query,
            region=region,
            ats_type=ats_type,
        )
        batches += 1
        crawled = int(result.get("boards_crawled") or 0)
        if crawled == 0:
            break
        total_boards += crawled
        total_created += int(result.get("created") or 0)
        total_updated += int(result.get("updated") or 0)
        total_verify += int(result.get("verify_tasks_queued") or 0)
        all_errors.extend(result.get("errors") or [])
        # Avoid hammering free Render with one endless request
        if batches >= 20:
            break
    return {
        "boards_crawled": total_boards,
        "created": total_created,
        "updated": total_updated,
        "errors": all_errors[:40],
        "batches": batches,
        "verify_tasks_queued": total_verify,
        "continuous": True,
        "message": (
            f"Continuous crawl: {total_boards} boards across {batches} batches"
            + (f"; queued {total_verify} Playwright verify tasks" if total_verify else "")
        ),
    }


def _expire_missing(db: Session, board: EmployerBoard, records: list[dict]) -> int:
    """Mark this board's jobs that are no longer on its public listing as expired."""
    live = {str(r.get("source_job_id")) for r in records if r.get("source_job_id") is not None}
    stale = (
        db.query(Job)
        .filter(
            Job.employer_board_id == board.id,
            Job.status != "expired",
            Job.user_state != "applied",
        )
        .all()
    )
    expired = 0
    for job in stale:
        if job.source_job_id and str(job.source_job_id) not in live:
            job.status = "expired"
            expired += 1
    return expired


def _skip_detail_ids(db: Session, board: EmployerBoard) -> list[str]:
    if (board.metadata_json or {}).get("detail_version") != DETAIL_VERSION:
        return []
    known = [
        row[0]
        for row in db.query(Job.source_job_id)
        .filter(Job.employer_board_id == board.id, Job.source_job_id.isnot(None))
        .all()
    ]
    return known + list((board.metadata_json or {}).get("detailed_ids") or [])


def _remember_detailed(board: EmployerBoard, records: list[dict]) -> None:
    meta = dict(board.metadata_json or {})
    ids = list(meta.get("detailed_ids") or []) if meta.get("detail_version") == DETAIL_VERSION else []
    seen = set(ids)
    ids += [str(r["source_job_id"]) for r in records if r.get("_detailed") and str(r["source_job_id"]) not in seen]
    meta["detailed_ids"] = ids[-DETAILED_IDS_KEEP:]
    meta["detail_version"] = DETAIL_VERSION
    board.metadata_json = meta


async def _fetch_board(
    board: EmployerBoard,
    *,
    query: str,
    limit: int,
    skip_detail_ids: Optional[list[str]] = None,
) -> list[dict]:
    ats = board.ats_type
    criteria = {"query": query, "limit": limit, "gap_seconds": BOARD_GAP_SECONDS}
    if ats in DETAIL_TYPES:
        adapter = WorkdayAdapter() if ats == "workday" else SmartRecruitersAdapter()
        return list(
            await adapter.search_jobs(
                {
                    "boards": [board.board_token],
                    "company_name": board.company_name,
                    "skip_detail_ids": skip_detail_ids or [],
                }
            )
        )
    if ats == "greenhouse":
        return list(await GreenhouseAdapter().search_jobs({**criteria, "boards": [board.board_token]}))
    if ats == "lever":
        return list(await LeverAdapter().search_jobs({**criteria, "companies": [board.board_token]}))
    if ats == "ashby":
        return list(await AshbyAdapter().search_jobs({**criteria, "boards": [board.board_token]}))
    if ats in {"rss", "career_xml"}:
        adapter = RssFeedAdapter()
        return list(
            await adapter.search_jobs(
                {
                    "query": query,
                    "limit": limit,
                    "feeds": [board.board_token],
                    "company_name": board.company_name,
                }
            )
        )
    return []


def _enrich_and_qc(
    db: Session,
    job: Job,
    employer_board_id: UUID,
    active_check: dict | None = None,
) -> None:
    extracted = extract_job_fields(
        {
            "job_title": job.job_title,
            "location": job.location,
            "description_text": job.description_text,
            "experience_min": job.experience_min,
            "experience_max": job.experience_max,
            "work_mode": job.work_mode,
            "lpa_min": job.lpa_min,
            "lpa_max": job.lpa_max,
        }
    )
    job.extracted_json = extracted
    job.employer_board_id = employer_board_id
    if extracted.get("experience_min") is not None:
        job.experience_min = extracted["experience_min"]
    if extracted.get("experience_max") is not None:
        job.experience_max = extracted["experience_max"]
    if extracted.get("work_mode") and job.work_mode in {"unknown", "", None}:
        job.work_mode = extracted["work_mode"]
    if extracted.get("lpa_min") is not None and job.lpa_min is None:
        job.lpa_min = extracted["lpa_min"]
    if extracted.get("lpa_max") is not None and job.lpa_max is None:
        job.lpa_max = extracted["lpa_max"]
    if job.portal_status in {None, "", "discovered"}:
        job.portal_status = "qc_pending"
    apply_qc_to_job(db, job, active_check=active_check)
    db.add(job)
