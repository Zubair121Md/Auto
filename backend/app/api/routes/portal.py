from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.models.job import Job
from app.schemas.jobs import JobOut
from app.schemas.portal import EmployerBoardOut, EmployerCrawlRequest, PortalDecisionRequest
from app.services import employer_catalog, employer_discovery
from app.services.quality_control import publish_job, reject_job

router = APIRouter(prefix="/api/v1", tags=["portal"])


@router.get("/employers/stats")
def employers_stats(db: Session = Depends(get_db)) -> dict:
    return employer_catalog.employer_stats(db)


@router.post("/employers/sync")
def sync_employers(db: Session = Depends(get_db)) -> dict:
    return employer_catalog.sync_employer_catalog(db)


@router.get("/employers", response_model=list[EmployerBoardOut])
def list_employers(
    ats_type: str | None = None,
    region: str | None = None,
    enabled: bool | None = True,
    limit: int = Query(default=50, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> list:
    return employer_catalog.list_employers(
        db, ats_type=ats_type, region=region, enabled=enabled, limit=limit, offset=offset
    )


@router.post("/employers/crawl")
async def crawl_employers(
    payload: EmployerCrawlRequest, db: Session = Depends(get_db)
) -> dict:
    if payload.continuous:
        return await employer_discovery.crawl_employer_continuous(
            db,
            batch_size=payload.batch_size,
            max_boards=payload.max_boards,
            query=payload.query,
            region=payload.region or None,
            ats_type=payload.ats_type or None,
        )
    return await employer_discovery.crawl_employer_batch(
        db,
        batch_size=payload.batch_size,
        query=payload.query,
        region=payload.region or None,
        ats_type=payload.ats_type or None,
    )


@router.get("/portal/listings", response_model=list[JobOut])
def portal_listings(
    status: str = Query(default="published"),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list:
    q = db.query(Job).filter(Job.portal_status == status)
    return q.order_by(Job.published_at.desc().nullslast(), Job.match_score.desc().nullslast()).limit(limit).all()


@router.get("/portal/queue", response_model=list[JobOut])
def portal_queue(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list:
    return (
        db.query(Job)
        .filter(Job.portal_status.in_(["pending_approval", "qc_pending"]))
        .order_by(Job.match_score.desc().nullslast(), Job.first_seen_at.desc())
        .limit(limit)
        .all()
    )


@router.post("/portal/listings/{job_id}/publish", response_model=JobOut)
def publish_listing(job_id: UUID, db: Session = Depends(get_db)) -> Job:
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    try:
        publish_job(db, job)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    db.commit()
    db.refresh(job)
    return job


@router.post("/portal/listings/{job_id}/reject", response_model=JobOut)
def reject_listing(
    job_id: UUID, payload: PortalDecisionRequest, db: Session = Depends(get_db)
) -> Job:
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    reject_job(db, job, payload.reason)
    db.commit()
    db.refresh(job)
    return job
