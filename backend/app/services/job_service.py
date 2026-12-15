from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import and_, case, func, or_
from sqlalchemy.orm import Session, load_only

from app.integrations.adzuna import AdzunaAdapter
from app.integrations.arbeitnow import ArbeitnowAdapter
from app.integrations.ashby import AshbyAdapter
from app.integrations.greenhouse import GreenhouseAdapter
from app.integrations.lever import LeverAdapter
from app.integrations.manual_import import ManualImportAdapter
from app.integrations.remotive import RemotiveAdapter
from app.integrations.rss_feeds import RssFeedAdapter
from app.integrations.sources_registry import SOURCE_CATALOG, reviewed_at
from app.models.candidate import CandidateProfile, RoleProfile
from app.models.job import Job, JobMatch, SourceIntegration
from app.services.matching import pick_best_role
from app.services.profile_service import get_or_create_profile
from app.utils.normalize import normalize_job
from app.utils.experience_gate import is_junior_experience_job
from app.utils.india_locations import (
    INDIA_ANY_TOKENS,
    city_tokens,
    is_india_eligible_job,
    location_matches_cities,
)

ADAPTERS = {
    "remotive": RemotiveAdapter,
    "arbeitnow": ArbeitnowAdapter,
    "greenhouse": GreenhouseAdapter,
    "lever": LeverAdapter,
    "adzuna": AdzunaAdapter,
    "ashby": AshbyAdapter,
    "rss": RssFeedAdapter,
}


def ensure_sources(db: Session) -> list[SourceIntegration]:
    from app.core.config import get_settings

    settings = get_settings()
    adzuna_ready = bool(settings.adzuna_app_id and settings.adzuna_app_key)
    existing = {s.source_name: s for s in db.query(SourceIntegration).all()}
    changed = False
    for item in SOURCE_CATALOG:
        status = item["status"]
        reason = item["reason"]
        if item["source_name"] == "adzuna":
            if adzuna_ready:
                status = "Available"
                reason = "Official Adzuna API configured (India country=in)."
            else:
                status = "Requires configuration"
                reason = (
                    "Set ADZUNA_APP_ID + ADZUNA_APP_KEY on the API host to enable India search."
                )
        row = existing.get(item["source_name"])
        if row:
            row.display_name = item["display_name"]
            row.access_method = item["access_method"]
            row.status = status
            row.enabled = item["enabled"]
            row.base_url = item.get("base_url")
            row.reason = reason
            row.configuration_json = item.get("configuration_json") or {}
            changed = True
            continue
        db.add(
            SourceIntegration(
                source_name=item["source_name"],
                display_name=item["display_name"],
                access_method=item["access_method"],
                status=status,
                permission_review_status="reviewed",
                permission_reviewed_at=reviewed_at(),
                enabled=item["enabled"],
                base_url=item.get("base_url"),
                reason=reason,
                configuration_json=item.get("configuration_json") or {},
            )
        )
        changed = True
    if changed:
        db.commit()
    return db.query(SourceIntegration).order_by(SourceIntegration.display_name).all()


def list_sources(db: Session) -> list[SourceIntegration]:
    return ensure_sources(db)


def _apply_match(db: Session, job: Job, profile: CandidateProfile, normalized: dict) -> None:
    roles = (
        db.query(RoleProfile)
        .filter(RoleProfile.candidate_profile_id == profile.id)
        .all()
    )
    best = pick_best_role(roles, normalized)
    if not best:
        job.match_score = None
        job.match_explanation = "No enabled role profiles."
        return

    job.matched_role_slug = best.role.slug
    job.matched_role_name = best.role.name
    job.matched_resume_id = best.role.resume_id
    job.lpa_fit_status = best.lpa_status
    job.lpa_fit_explanation = best.lpa_explanation
    job.match_score = best.score
    job.match_explanation = best.explanation

    match = JobMatch(
        job_id=job.id,
        candidate_profile_id=profile.id,
        role_profile_id=best.role.id,
        overall_score=best.score,
        eligibility_status=best.eligibility_status,
        score_breakdown_json=best.score_breakdown,
        strengths_json=best.strengths,
        gaps_json=best.gaps,
        explanation=best.explanation,
    )
    db.add(match)


_DONE_STATES = frozenset({"applied", "dismissed"})


def _norm_url(url: str) -> str:
    from app.utils.normalize import canonicalize_url

    return canonicalize_url(url or "").rstrip("/").lower()


def _find_existing_job(db: Session, normalized: dict[str, Any]) -> Job | None:
    """Match scrapes to known rows so applied/skipped jobs never reopen as new."""
    if normalized.get("source_job_id"):
        hit = (
            db.query(Job)
            .filter(
                Job.source_name == normalized["source_name"],
                Job.source_job_id == normalized["source_job_id"],
            )
            .first()
        )
        if hit:
            return hit

    url = _norm_url(str(normalized.get("canonical_url") or ""))
    if url and url != "about:blank":
        # Same listing URL (any source), with/without trailing slash.
        url_norm = func.lower(func.regexp_replace(Job.canonical_url, "/+$", ""))
        done_first = case((Job.user_state.in_(list(_DONE_STATES)), 0), else_=1)
        hit = (
            db.query(Job)
            .filter(url_norm == url)
            .order_by(done_first, Job.last_seen_at.desc())
            .first()
        )
        if hit:
            return hit

    hit = db.query(Job).filter(Job.content_hash == normalized["content_hash"]).first()
    if hit:
        return hit

    title = (normalized.get("job_title") or "").strip().lower()
    company = (normalized.get("company_name") or "").strip().lower()
    if not title or not company:
        return None

    # Prefer absorbing into an applied/skipped sibling (same title+company).
    done_first = case((Job.user_state.in_(list(_DONE_STATES)), 0), else_=1)
    siblings = (
        db.query(Job)
        .filter(
            func.lower(Job.job_title) == title,
            func.lower(Job.company_name) == company,
        )
        .order_by(done_first, Job.last_seen_at.desc())
        .limit(20)
        .all()
    )
    for job in siblings:
        if job.user_state in _DONE_STATES:
            return job
    # Same title+company+rough location → update instead of duplicating.
    loc = (normalized.get("location") or "").strip().lower()
    for job in siblings:
        jl = (job.location or "").strip().lower()
        if not loc or not jl or loc in jl or jl in loc:
            return job
    return None


def upsert_normalized_job(
    db: Session, normalized: dict[str, Any], profile: CandidateProfile
) -> tuple[Job, bool]:
    existing = _find_existing_job(db, normalized)

    junior_ok = is_junior_experience_job(
        normalized.get("job_title") or "",
        normalized.get("description_text") or "",
        normalized.get("experience_min"),
        normalized.get("experience_max"),
    )

    if existing:
        prior_state = existing.user_state or "new"
        existing.last_seen_at = datetime.now(timezone.utc)
        # Keep identity fields fresh, but never reopen applied/skipped into Open.
        existing.description_text = normalized["description_text"] or existing.description_text
        existing.location = normalized["location"] or existing.location
        existing.lpa_min = normalized.get("lpa_min") or existing.lpa_min
        existing.lpa_max = normalized.get("lpa_max") or existing.lpa_max
        if normalized.get("experience_min") is not None:
            existing.experience_min = normalized.get("experience_min")
        if normalized.get("experience_max") is not None:
            existing.experience_max = normalized.get("experience_max")
        if normalized.get("source_job_id") and not existing.source_job_id:
            existing.source_job_id = normalized["source_job_id"]
        if normalized.get("canonical_url") and (
            not existing.canonical_url or existing.canonical_url == "about:blank"
        ):
            existing.canonical_url = normalized["canonical_url"]
        existing.content_hash = normalized.get("content_hash") or existing.content_hash
        # Keep senior / 3+ YOE roles out of the active junior feed
        if not junior_ok:
            existing.status = "expired"
            prior_issues = list((existing.qc_json or {}).get("issues") or [])
            if "experience_above_0_2" not in prior_issues:
                prior_issues.append("experience_above_0_2")
            existing.qc_json = {**(existing.qc_json or {}), "issues": prior_issues}
        elif prior_state not in _DONE_STATES:
            existing.status = normalized.get("status") or existing.status
        # Critical: never reset applied / dismissed from a re-scrape
        existing.user_state = prior_state
        db.query(JobMatch).filter(JobMatch.job_id == existing.id).delete()
        _apply_match(db, existing, profile, normalized)
        db.commit()
        db.refresh(existing)
        return existing, False

    fields = {k: v for k, v in normalized.items() if hasattr(Job, k)}
    fields.setdefault("portal_status", "discovered")
    fields.setdefault("user_state", "new")
    if not junior_ok:
        fields["status"] = "expired"
        fields["qc_json"] = {"issues": ["experience_above_0_2"]}
    job = Job(**fields)
    db.add(job)
    db.flush()
    _apply_match(db, job, profile, normalized)
    db.commit()
    db.refresh(job)
    return job, True


async def import_manual(db: Session, payload: dict[str, Any]) -> Job:
    profile = get_or_create_profile(db)
    ensure_sources(db)
    adapter = ManualImportAdapter()
    records = list(await adapter.search_jobs(payload))
    if not records:
        raise HTTPException(status_code=400, detail="Provide a URL and/or job description")
    normalized = normalize_job(records[0])
    job, _ = upsert_normalized_job(db, normalized, profile)
    return job


async def search_jobs(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    profile = get_or_create_profile(db)
    ensure_sources(db)
    source = (payload.get("source") or "remotive").strip()
    if source == "all":
        return await discover_all(db, payload)

    if source == "manual_import":
        return {
            "created": 0,
            "updated": 0,
            "jobs": [],
            "message": "Use /jobs/import for manual entries.",
        }

    adapter_cls = ADAPTERS.get(source)
    if not adapter_cls:
        src = (
            db.query(SourceIntegration)
            .filter(SourceIntegration.source_name == source)
            .first()
        )
        status = src.status if src else "Unavailable"
        raise HTTPException(
            status_code=400,
            detail=(
                f"Source '{source}' is {status}. "
                "Supported continuous sources: remotive, arbeitnow, greenhouse, lever, adzuna."
            ),
        )

    adapter = adapter_cls()
    try:
        records = list(await adapter.search_jobs(payload))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=502, detail=f"{source} search failed: {exc}"
        ) from exc

    return _ingest_records(db, profile, records)


async def discover_all(db: Session, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """Run all permitted continuous sources (24/7 scheduler uses this)."""
    from app.core.config import get_settings

    settings = get_settings()
    profile = get_or_create_profile(db)
    ensure_sources(db)
    payload = dict(payload or {})
    payload.setdefault("query", settings.scheduler_default_query)
    payload.setdefault("limit", settings.scheduler_search_limit)
    # India-first for Adzuna and location-aware adapters
    payload.setdefault("country", settings.adzuna_country or "in")
    payload.setdefault("preferred_market", settings.preferred_market)

    sources = [
        s.strip()
        for s in (payload.get("sources") or settings.scheduler_sources).split(",")
        if s.strip() and s.strip() in ADAPTERS
    ]
    created = 0
    updated = 0
    jobs: list[Job] = []
    errors: list[str] = []
    per_source: dict[str, dict[str, int]] = {}

    for source in sources:
        adapter = ADAPTERS[source]()
        try:
            records = list(await adapter.search_jobs(payload))
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{source}: {exc}")
            continue
        result = _ingest_records(db, profile, records)
        created += result["created"]
        updated += result["updated"]
        jobs.extend(result["jobs"])
        per_source[source] = {
            "created": result["created"],
            "updated": result["updated"],
            "count": len(result["jobs"]),
        }

    verify_queued = 0
    from app.services import agent_service

    try:
        verify_queued = len(
            agent_service.create_verify_tasks(db, limit=min(150, max(created + updated, 60)))
        )
    except Exception:  # noqa: BLE001
        verify_queued = 0

    # Top up Open pipeline toward target (~150) via employer boards when short
    crawl_extra: dict[str, Any] = {}
    try:
        target = int(settings.target_open_jobs or 150)
        open_now = len(
            list_jobs(
                db,
                cities="hyderabad,bangalore",
                india_only=True,
                unapplied_only=True,
                verified_only=True,
            )
        )
        if open_now < target:
            need = target - open_now
            from app.services import employer_discovery as _ed

            crawl_extra = await _ed.crawl_employer_batch(
                db,
                batch_size=200,
                query="",
            )
            try:
                verify_queued += len(
                    agent_service.create_verify_tasks(db, limit=min(150, need + 40))
                )
            except Exception:  # noqa: BLE001
                pass
    except Exception as exc:  # noqa: BLE001
        crawl_extra = {"error": str(exc)[:200]}

    return {
        "created": created + int(crawl_extra.get("created") or 0),
        "updated": updated + int(crawl_extra.get("updated") or 0),
        "jobs": jobs,
        "per_source": per_source,
        "errors": errors,
        "verify_tasks_queued": verify_queued,
        "employer_crawl": {
            "boards": crawl_extra.get("boards_crawled"),
            "created": crawl_extra.get("created"),
            "updated": crawl_extra.get("updated"),
        }
        if crawl_extra
        else None,
        "message": (
            f"Discovery finished across {len(sources)} sources"
            + (f"; queued {verify_queued} India posting checks" if verify_queued else "")
            + (
                f"; employer boards +{crawl_extra.get('created') or 0}"
                if crawl_extra.get("created") is not None
                else ""
            )
        ),
    }


def _ingest_records(
    db: Session, profile: CandidateProfile, records: list[dict]
) -> dict[str, Any]:
    created = 0
    updated = 0
    jobs: list[Job] = []
    for raw in records:
        normalized = normalize_job(raw)
        job, is_new = upsert_normalized_job(db, normalized, profile)
        jobs.append(job)
        if is_new:
            created += 1
        else:
            updated += 1
    return {"created": created, "updated": updated, "jobs": jobs}


def job_stats(db: Session) -> dict[str, Any]:
    verified = Job.qc_json.contains({"listing_verified": True})
    # India location gate (no bare / US remote)
    india_loc = or_(*[Job.location.ilike(f"%{token}%") for token in INDIA_ANY_TOKENS])
    not_placeholder = and_(
        ~Job.canonical_url.ilike("%example.com%"),
        ~Job.canonical_url.ilike("%example.org%"),
        Job.canonical_url != "about:blank",
    )
    base = db.query(Job).filter(
        Job.status != "expired", verified, india_loc, not_placeholder
    )
    total = base.count()
    interested = (
        db.query(Job)
        .filter(
            Job.user_state == "interested",
            Job.status != "expired",
            verified,
            india_loc,
            not_placeholder,
        )
        .count()
    )
    saved = (
        db.query(Job)
        .filter(
            Job.user_state == "saved",
            Job.status != "expired",
            verified,
            india_loc,
            not_placeholder,
        )
        .count()
    )
    applied = (
        db.query(Job)
        .filter(
            Job.user_state == "applied",
            Job.status != "expired",
            verified,
            india_loc,
            not_placeholder,
        )
        .count()
    )
    strong = (
        db.query(Job)
        .filter(
            Job.match_score >= 55,
            Job.status != "expired",
            verified,
            india_loc,
            not_placeholder,
        )
        .count()
    )
    with_real_url = (
        db.query(Job)
        .filter(
            Job.status != "expired",
            verified,
            india_loc,
            not_placeholder,
            Job.canonical_url.isnot(None),
            Job.canonical_url.ilike("http%"),
        )
        .count()
    )
    pending_verify = (
        db.query(Job)
        .filter(Job.status != "expired", ~verified, not_placeholder, india_loc)
        .count()
    )
    verified_any = (
        db.query(Job)
        .filter(Job.status != "expired", verified, not_placeholder)
        .count()
    )
    return {
        "jobs_total": total,
        "strong_matches": strong,
        "interested": interested,
        "saved": saved,
        "applied": applied,
        "openable_listings": with_real_url,
        "pending_verify": pending_verify,
        "verified_any": verified_any,
    }


def list_pending_india_verify(db: Session, *, limit: int = 40) -> list[Job]:
    """India-eligible jobs not yet agent-verified (for Local agent / dashboard)."""
    verified = Job.qc_json.contains({"listing_verified": True})
    india_loc = or_(*[Job.location.ilike(f"%{token}%") for token in INDIA_ANY_TOKENS])
    rows = (
        db.query(Job)
        .filter(
            Job.status != "expired",
            ~verified,
            india_loc,
            ~Job.canonical_url.ilike("%example.com%"),
            Job.canonical_url != "about:blank",
        )
        .order_by(Job.match_score.desc().nullslast(), Job.last_seen_at.desc())
        .limit(limit * 3)
        .all()
    )
    return [
        j
        for j in rows
        if is_india_eligible_job(j.location or "", j.description_text or "", j.work_mode or "")
        and is_junior_experience_job(
            j.job_title or "",
            j.description_text or "",
            j.experience_min,
            j.experience_max,
        )
    ][:limit]


PLACEHOLDER_URL_FRAGMENTS = (
    "example.com",
    "example.org",
    "example.net",
    "example-corp",
    "about:blank",
    ".test/",
    ".test?",
    ".invalid/",
)


def cleanup_placeholder_jobs(db: Session) -> dict[str, int]:
    """Expire test/placeholder jobs and drop applications that only point at them."""
    from app.models.application import Application

    expired = 0
    jobs = db.query(Job).all()
    bad_ids: list = []
    for job in jobs:
        url = (job.canonical_url or "").lower()
        if (
            any(frag in url for frag in PLACEHOLDER_URL_FRAGMENTS)
            or not url.startswith("http")
            or re.search(r"\.(test|invalid)(/|\?|$)", url)
        ):
            if job.status != "expired":
                job.status = "expired"
                job.portal_status = "qc_failed"
                job.qc_json = {**(job.qc_json or {}), "issues": ["placeholder_url"]}
                expired += 1
            bad_ids.append(job.id)

    removed_apps = 0
    if bad_ids:
        removed_apps = (
            db.query(Application)
            .filter(Application.job_id.in_(bad_ids))
            .delete(synchronize_session=False)
        )
    db.commit()
    return {"expired_jobs": expired, "removed_applications": int(removed_apps or 0)}


def repair_listing_urls(db: Session, *, limit: int = 80) -> dict[str, int]:
    """
    Rewrite marketing ?gh_jid= URLs to Greenhouse embed forms and expire dead GH jobs.
    Call after crawl / when Open listing shows empty careers filters.
    """
    from app.utils.greenhouse_urls import extract_greenhouse_ids, prefer_greenhouse_job_url
    import httpx

    rewritten = 0
    expired = 0
    checked = 0
    jobs = (
        db.query(Job)
        .filter(Job.status != "expired")
        .order_by(Job.last_seen_at.desc())
        .limit(400)
        .all()
    )
    with httpx.Client(timeout=8.0) as client:
        for job in jobs:
            meta = job.raw_source_metadata_json or {}
            board = str(meta.get("board") or "").strip().lower()
            url = job.canonical_url or ""
            jid = job.source_job_id or ""
            b2, j2 = extract_greenhouse_ids(url)
            board = board or (b2 or "")
            jid = jid or (j2 or "")
            if not board and "syndigo" in (job.company_name or "").lower():
                board = "syndigo"
            looks_gh = bool(
                board
                and jid
                and (
                    "greenhouse" in url
                    or "gh_jid=" in url
                    or "job-boards.greenhouse" in url
                    or job.source_name == "greenhouse"
                    or "syndigo.com" in url
                )
            )
            if not looks_gh:
                continue
            preferred = prefer_greenhouse_job_url(
                absolute_url=url, board=board, job_id=jid
            )
            if preferred and preferred != url:
                job.canonical_url = preferred
                rewritten += 1
                url = preferred
            if checked >= limit:
                continue
            checked += 1
            try:
                api = f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs/{jid}"
                resp = client.get(api)
                if resp.status_code == 404:
                    job.status = "expired"
                    prior = list((job.qc_json or {}).get("issues") or [])
                    if "greenhouse_job_not_found" not in prior:
                        prior.append("greenhouse_job_not_found")
                    job.qc_json = {
                        **(job.qc_json or {}),
                        "listing_verified": False,
                        "issues": prior,
                    }
                    expired += 1
            except Exception:  # noqa: BLE001
                pass
    db.commit()
    return {"rewritten": rewritten, "expired_dead": expired, "checked": checked}


def list_jobs(
    db: Session,
    *,
    q: Optional[str] = None,
    location: Optional[str] = None,
    cities: Optional[str] = None,
    source: Optional[str] = None,
    role_slug: Optional[str] = None,
    work_mode: Optional[str] = None,
    lpa_fit: Optional[str] = None,
    user_state: Optional[str] = None,
    min_score: Optional[float] = None,
    india_only: bool = True,
    unapplied_only: bool = False,
    openable_only: bool = False,
    verified_only: bool = True,
) -> list[Job]:
    # Omit heavy Text/JSONB columns — listing them on every /jobs poll was the
    # main Supabase egress driver (full JDs shipped to Render + the browser).
    query = db.query(Job).options(
        load_only(
            Job.id,
            Job.source_name,
            Job.source_job_id,
            Job.canonical_url,
            Job.company_name,
            Job.job_title,
            Job.location,
            Job.work_mode,
            Job.employment_type,
            Job.experience_min,
            Job.experience_max,
            Job.salary_min,
            Job.salary_max,
            Job.salary_currency,
            Job.salary_unit,
            Job.lpa_min,
            Job.lpa_max,
            Job.posted_at,
            Job.first_seen_at,
            Job.last_seen_at,
            Job.status,
            Job.user_state,
            Job.matched_role_slug,
            Job.matched_role_name,
            Job.matched_resume_id,
            Job.lpa_fit_status,
            Job.match_score,
            Job.portal_status,
            Job.qc_json,
            Job.employer_board_id,
            Job.published_at,
        )
    ).filter(Job.status != "expired")
    # Hide placeholder/test listing URLs from the feed
    query = query.filter(
        ~Job.canonical_url.ilike("%example.com%"),
        ~Job.canonical_url.ilike("%example.org%"),
        Job.canonical_url != "about:blank",
    )
    # Dismissed / applied leave the open feed unless that state is explicitly requested
    requested_state = (user_state or "").strip().lower()
    if requested_state not in {"dismissed", "applied"}:
        query = query.filter(Job.user_state != "dismissed")
        query = query.filter(Job.user_state != "applied")
    if openable_only:
        query = query.filter(
            Job.canonical_url.isnot(None),
            Job.canonical_url.ilike("http%"),
        )
    if verified_only:
        # Only listings the local Playwright worker confirmed still active
        query = query.filter(Job.qc_json.contains({"listing_verified": True}))
    if unapplied_only:
        from app.models.application import Application

        applied_ids = (
            db.query(Application.job_id)
            .filter(Application.status == "SUBMITTED_BY_USER")
            .subquery()
        )
        query = query.filter(~Job.id.in_(applied_ids))
    if q:
        like = f"%{q}%"
        # Title/company only — scanning description_text on every search is costly egress.
        query = query.filter(
            (Job.job_title.ilike(like)) | (Job.company_name.ilike(like))
        )

    city_keys = [c.strip() for c in (cities or "").split(",") if c.strip()]
    if city_keys:
        tokens = city_tokens(city_keys)
        if tokens:
            query = query.filter(or_(*[Job.location.ilike(f"%{token}%") for token in tokens]))
    elif location:
        loc = location.strip().lower()
        if loc in {"india", "in", "india/remote"}:
            query = query.filter(
                or_(*[Job.location.ilike(f"%{token}%") for token in INDIA_ANY_TOKENS])
            )
        else:
            query = query.filter(Job.location.ilike(f"%{location}%"))
    elif india_only:
        query = query.filter(
            or_(*[Job.location.ilike(f"%{token}%") for token in INDIA_ANY_TOKENS])
        )

    if source:
        query = query.filter(Job.source_name == source)
    if role_slug:
        query = query.filter(Job.matched_role_slug == role_slug)
    if work_mode:
        query = query.filter(Job.work_mode == work_mode)
    if lpa_fit:
        query = query.filter(Job.lpa_fit_status == lpa_fit)
    if user_state:
        query = query.filter(Job.user_state == user_state)
    if min_score is not None:
        query = query.filter(Job.match_score >= min_score)

    # Newest postings first so fresh openings aren't missed; score breaks ties.
    jobs = query.order_by(
        func.coalesce(Job.posted_at, Job.first_seen_at).desc(),
        Job.match_score.desc().nullslast(),
    ).all()
    # Crawl already gates on full JD text; list uses location/title/exp columns only
    # so we never re-pull description_text for the feed.
    if city_keys:
        jobs = [
            j
            for j in jobs
            if location_matches_cities(j.location, city_keys, "")
        ]
    elif india_only:
        jobs = [
            j
            for j in jobs
            if is_india_eligible_job(j.location or "", "", j.work_mode or "")
        ]
    jobs = [
        j
        for j in jobs
        if is_junior_experience_job(
            j.job_title or "",
            "",
            j.experience_min,
            j.experience_max,
        )
    ]
    return jobs


def get_job(db: Session, job_id: UUID) -> Job:
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


def job_to_list_dict(job: Job) -> dict[str, Any]:
    """Serialize a list-row Job without touching deferred JD / blob columns."""
    return {
        "id": job.id,
        "source_name": job.source_name,
        "source_job_id": job.source_job_id,
        "canonical_url": job.canonical_url,
        "company_name": job.company_name,
        "job_title": job.job_title,
        "location": job.location,
        "work_mode": job.work_mode,
        "employment_type": job.employment_type,
        "experience_min": job.experience_min,
        "experience_max": job.experience_max,
        "salary_min": job.salary_min,
        "salary_max": job.salary_max,
        "salary_currency": job.salary_currency,
        "salary_unit": job.salary_unit,
        "lpa_min": job.lpa_min,
        "lpa_max": job.lpa_max,
        "description_text": "",
        "posted_at": job.posted_at,
        "first_seen_at": job.first_seen_at,
        "last_seen_at": job.last_seen_at,
        "status": job.status,
        "user_state": job.user_state,
        "matched_role_slug": job.matched_role_slug,
        "matched_role_name": job.matched_role_name,
        "matched_resume_id": job.matched_resume_id,
        "lpa_fit_status": job.lpa_fit_status,
        "lpa_fit_explanation": None,
        "match_score": job.match_score,
        "match_explanation": None,
        "portal_status": job.portal_status,
        "extracted_json": {},
        "qc_json": job.qc_json or {},
        "employer_board_id": job.employer_board_id,
        "published_at": job.published_at,
    }


def set_job_state(db: Session, job_id: UUID, state: str) -> Job:
    if state not in {"new", "saved", "dismissed", "interested", "applied"}:
        raise HTTPException(status_code=400, detail="Invalid state")
    job = get_job(db, job_id)
    job.user_state = state
    db.commit()
    db.refresh(job)
    return job


def mark_job_applied(db: Session, job_id: UUID, *, applied: bool = True) -> Job:
    """Tick / untick Applied on a job (keeps everything on Jobs — no Applications tab needed)."""
    from app.models.application import Application
    from app.services.application_service import prepare_application, update_application
    from app.services.profile_service import get_or_create_profile

    job = get_job(db, job_id)
    if applied:
        app = prepare_application(db, job_id, notes="Marked applied from Jobs tick")
        if app.status != "SUBMITTED_BY_USER":
            update_application(db, app.id, status="SUBMITTED_BY_USER")
        job = get_job(db, job_id)
        job.user_state = "applied"
    else:
        job.user_state = "new"
        profile = get_or_create_profile(db)
        app = (
            db.query(Application)
            .filter(
                Application.job_id == job_id,
                Application.candidate_profile_id == profile.id,
            )
            .first()
        )
        if app and app.status == "SUBMITTED_BY_USER":
            app.status = "READY_TO_APPLY"
            app.applied_at = None
    db.commit()
    db.refresh(job)
    return job


def rematch_job(db: Session, job_id: UUID) -> Job:
    profile = get_or_create_profile(db)
    job = get_job(db, job_id)
    normalized = {
        "job_title": job.job_title,
        "company_name": job.company_name,
        "location": job.location,
        "description_text": job.description_text,
        "lpa_min": job.lpa_min,
        "lpa_max": job.lpa_max,
        "canonical_url": job.canonical_url,
        "source_name": job.source_name,
    }
    db.query(JobMatch).filter(JobMatch.job_id == job.id).delete()
    _apply_match(db, job, profile, normalized)
    db.commit()
    db.refresh(job)
    return job
