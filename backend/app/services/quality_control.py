"""Quality control: duplicates, expiry heuristics, broken-link checks, validation."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
from sqlalchemy.orm import Session

from app.models.job import Job


def _valid_url(url: str) -> bool:
    if not url or url == "about:blank":
        return False
    parsed = urlparse(url)
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def validate_job_record(job: Job) -> dict[str, Any]:
    issues: list[str] = []
    if not (job.job_title or "").strip() or job.job_title == "Untitled role":
        issues.append("missing_title")
    if not (job.company_name or "").strip() or job.company_name == "Unknown":
        issues.append("missing_company")
    if not _valid_url(job.canonical_url):
        issues.append("invalid_url")
    if len(job.description_text or "") < 40:
        issues.append("thin_description")

    # Expiry heuristic: older than 90 days without refresh → stale
    stale = False
    ref = job.last_seen_at or job.posted_at or job.first_seen_at
    if ref:
        if ref.tzinfo is None:
            ref = ref.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) - ref > timedelta(days=90):
            stale = True
            issues.append("stale_90d")

    status = "qc_failed" if ("invalid_url" in issues or "missing_title" in issues) else (
        "expired" if stale else "pending_approval"
    )
    return {
        "issues": issues,
        "passed": status == "pending_approval",
        "portal_status": status,
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }


async def check_link_alive(url: str, timeout: float = 12.0) -> dict[str, Any]:
    if not _valid_url(url):
        return {"ok": False, "status_code": None, "error": "invalid_url"}
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
            response = await client.head(url)
            if response.status_code >= 400:
                response = await client.get(url)
            ok = response.status_code < 400
            return {"ok": ok, "status_code": response.status_code, "error": "" if ok else "http_error"}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "status_code": None, "error": str(exc)[:200]}


def find_duplicate_ids(db: Session, job: Job) -> list[str]:
    """Same content hash or same canonical URL from another row."""
    rows = (
        db.query(Job)
        .filter(Job.id != job.id)
        .filter(
            (Job.content_hash == job.content_hash)
            | (Job.canonical_url == job.canonical_url)
        )
        .limit(10)
        .all()
    )
    return [str(r.id) for r in rows]


def apply_qc_to_job(
    db: Session,
    job: Job,
    *,
    check_duplicates: bool = True,
    active_check: dict | None = None,
) -> Job:
    report = validate_job_record(job)
    if active_check is not None:
        report["active_check"] = active_check
        if active_check.get("active") is False:
            report["issues"] = list(report.get("issues") or []) + ["inactive_posting"]
            report["portal_status"] = "expired"
            report["passed"] = False
        elif active_check.get("active") is True:
            # HTTP-alive listings can appear in Open immediately (0–2 YOE already gated at crawl)
            report["listing_verified"] = True
            report["listing_verified_via"] = "http"
            report["listing_verified_at"] = datetime.now(timezone.utc).isoformat()
    if check_duplicates:
        dups = find_duplicate_ids(db, job)
        if dups:
            report["issues"] = list(report.get("issues") or []) + ["duplicate"]
            report["duplicate_of"] = dups
            # Keep first-seen as published candidate; mark this as qc note only
            if job.portal_status == "discovered":
                report["passed"] = report.get("passed", True)
    # Merge so HTTP/Playwright verify flags accumulate
    job.qc_json = {**(job.qc_json or {}), **report}
    if job.portal_status in {"discovered", "qc_pending", "qc_failed"}:
        job.portal_status = report["portal_status"]
    if report["portal_status"] == "expired":
        job.status = "expired"
    return job


def publish_job(db: Session, job: Job) -> Job:
    if job.portal_status not in {"pending_approval", "published"}:
        raise ValueError(f"Cannot publish from status {job.portal_status}")
    job.portal_status = "published"
    job.published_at = datetime.now(timezone.utc)
    job.status = "active"
    return job


def reject_job(db: Session, job: Job, reason: str = "") -> Job:
    job.portal_status = "rejected"
    job.qc_json = {**(job.qc_json or {}), "reject_reason": reason}
    return job
