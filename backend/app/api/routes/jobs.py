from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.schemas.jobs import (
    JobOut,
    JobSearchRequest,
    JobSearchResult,
    JobStateRequest,
    ManualImportRequest,
    SourceOut,
)
from app.services import job_service

router = APIRouter(prefix="/api/v1", tags=["jobs"])


@router.get("/integrations", response_model=list[SourceOut])
def get_integrations(db: Session = Depends(get_db)) -> list[SourceOut]:
    return job_service.list_sources(db)


@router.post("/jobs/import", response_model=JobOut)
async def import_job(
    payload: ManualImportRequest, db: Session = Depends(get_db)
) -> JobOut:
    return await job_service.import_manual(db, payload.model_dump())


@router.post("/jobs/search", response_model=JobSearchResult)
async def search_jobs(
    payload: JobSearchRequest, db: Session = Depends(get_db)
) -> JobSearchResult:
    result = await job_service.search_jobs(db, payload.model_dump())
    return JobSearchResult(
        created=result["created"],
        updated=result["updated"],
        jobs=result["jobs"],
        message=result.get("message"),
        per_source=result.get("per_source"),
        errors=result.get("errors"),
    )


@router.post("/jobs/discover", response_model=JobSearchResult)
async def discover_jobs(
    payload: JobSearchRequest, db: Session = Depends(get_db)
) -> JobSearchResult:
    data = payload.model_dump()
    data["source"] = "all"
    result = await job_service.discover_all(db, data)
    return JobSearchResult(
        created=result["created"],
        updated=result["updated"],
        jobs=result["jobs"],
        message=result.get("message"),
        per_source=result.get("per_source"),
        errors=result.get("errors"),
    )


@router.get("/jobs/stats")
def jobs_stats(db: Session = Depends(get_db)) -> dict:
    return job_service.job_stats(db)


@router.get("/jobs/pending-verify", response_model=list[JobOut])
def pending_verify_jobs(
    limit: int = Query(default=40, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[JobOut]:
    """India/remote jobs waiting for Local agent posting check — visible list."""
    return job_service.list_pending_india_verify(db, limit=limit)


@router.post("/jobs/cleanup-placeholders")
def cleanup_placeholders(db: Session = Depends(get_db)) -> dict:
    """Remove example.com / about:blank test jobs so Open listing only hits real sites."""
    return job_service.cleanup_placeholder_jobs(db)


@router.post("/jobs/repair-listing-urls")
def repair_listing_urls(db: Session = Depends(get_db)) -> dict:
    """Rewrite ?gh_jid= marketing URLs to boards.greenhouse.io and expire dead GH jobs."""
    placeholders = job_service.cleanup_placeholder_jobs(db)
    repaired = job_service.repair_listing_urls(db)
    return {**placeholders, **repaired}


@router.get("/jobs", response_model=list[JobOut])
def list_jobs(
    q: Optional[str] = None,
    location: Optional[str] = None,
    cities: Optional[str] = None,
    source: Optional[str] = None,
    role_slug: Optional[str] = None,
    work_mode: Optional[str] = None,
    lpa_fit: Optional[str] = None,
    user_state: Optional[str] = None,
    india_only: bool = Query(default=True),
    min_score: Optional[float] = Query(default=None),
    unapplied_only: bool = Query(default=True),
    openable_only: bool = Query(default=False),
    verified_only: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> list[JobOut]:
    jobs = job_service.list_jobs(
        db,
        q=q,
        location=location,
        cities=cities,
        source=source,
        role_slug=role_slug,
        work_mode=work_mode,
        lpa_fit=lpa_fit,
        user_state=user_state,
        min_score=min_score,
        india_only=india_only,
        unapplied_only=unapplied_only,
        openable_only=openable_only,
        verified_only=verified_only,
    )
    # Build from loaded columns only — never touch deferred JD blobs (that would
    # lazy-load them and undo the egress savings).
    return [JobOut.model_validate(job_service.job_to_list_dict(j)) for j in jobs]


@router.get("/meta/india-cities")
def india_cities() -> dict:
    from app.utils.india_locations import DEFAULT_SELECTED_CITIES, INDIA_CITIES

    return {
        "cities": INDIA_CITIES,
        "defaults": DEFAULT_SELECTED_CITIES,
        "market": "India",
    }


@router.get("/jobs/{job_id}", response_model=JobOut)
def get_job(job_id: UUID, db: Session = Depends(get_db)) -> JobOut:
    return job_service.get_job(db, job_id)


@router.post("/jobs/{job_id}/save", response_model=JobOut)
def save_job(job_id: UUID, db: Session = Depends(get_db)) -> JobOut:
    return job_service.set_job_state(db, job_id, "saved")


@router.post("/jobs/{job_id}/dismiss", response_model=JobOut)
def dismiss_job(job_id: UUID, db: Session = Depends(get_db)) -> JobOut:
    return job_service.set_job_state(db, job_id, "dismissed")


@router.post("/jobs/{job_id}/interested", response_model=JobOut)
def interested_job(job_id: UUID, db: Session = Depends(get_db)) -> JobOut:
    return job_service.set_job_state(db, job_id, "interested")


@router.post("/jobs/{job_id}/applied", response_model=JobOut)
def applied_job(
    job_id: UUID,
    applied: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> JobOut:
    """Tick / untick Applied — stays on Jobs (no Applications tab)."""
    return job_service.mark_job_applied(db, job_id, applied=applied)


@router.post("/jobs/{job_id}/match", response_model=JobOut)
def rematch_job(job_id: UUID, db: Session = Depends(get_db)) -> JobOut:
    return job_service.rematch_job(db, job_id)
