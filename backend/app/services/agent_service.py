from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.agent import AgentTask, AgentWorker
from app.models.application import Application
from app.models.job import Job
from app.services.profile_service import get_or_create_profile
from app.services import rag_memory
from app.services.posting_status import interpret_playwright_result


def create_assist_task(db: Session, application_id: UUID) -> AgentTask:
    profile = get_or_create_profile(db)
    app = (
        db.query(Application)
        .filter(
            Application.id == application_id,
            Application.candidate_profile_id == profile.id,
        )
        .first()
    )
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")

    existing = (
        db.query(AgentTask)
        .filter(
            AgentTask.application_id == application_id,
            AgentTask.status.in_(["queued", "claimed", "running", "needs_user"]),
        )
        .first()
    )
    if existing:
        return existing

    try:
        packet = rag_memory.build_apply_packet(db, application_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    url = (packet.get("job") or {}).get("canonical_url") or ""
    if not url or "example.com" in url or url == "about:blank":
        raise HTTPException(
            status_code=400,
            detail="Application has no real listing URL for the local agent to open.",
        )

    task = AgentTask(
        application_id=app.id,
        candidate_profile_id=profile.id,
        task_type="assist_apply",
        status="queued",
        payload_json=packet,
    )
    db.add(task)
    if app.status == "USER_REVIEW":
        # Keep approval gate; agent may open page after READY_TO_APPLY preferred
        pass
    db.commit()
    db.refresh(task)
    return task


def claim_next_task(db: Session, worker_id: str) -> Optional[AgentTask]:
    profile = get_or_create_profile(db)
    task = (
        db.query(AgentTask)
        .filter(
            AgentTask.candidate_profile_id == profile.id,
            AgentTask.status == "queued",
        )
        .order_by(AgentTask.created_at.asc())
        .first()
    )
    if not task:
        heartbeat_worker(db, worker_id, status="online")
        return None
    task.status = "claimed"
    task.worker_id = worker_id
    task.updated_at = datetime.now(timezone.utc)
    # Keep worker row fresh without nested commits mid-claim
    row = db.query(AgentWorker).filter(AgentWorker.worker_id == worker_id).first()
    if not row:
        row = AgentWorker(worker_id=worker_id, platform="macos", status="busy")
        db.add(row)
    row.status = "busy"
    row.last_seen_at = datetime.now(timezone.utc)
    row.meta_json = {"task_id": str(task.id), "task_type": task.task_type}
    db.commit()
    db.refresh(task)
    return task


def update_task(
    db: Session,
    task_id: UUID,
    *,
    status: Optional[str] = None,
    result: Optional[dict[str, Any]] = None,
    error: Optional[str] = None,
) -> AgentTask:
    profile = get_or_create_profile(db)
    task = (
        db.query(AgentTask)
        .filter(AgentTask.id == task_id, AgentTask.candidate_profile_id == profile.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if status:
        task.status = status
    if result is not None:
        task.result_json = {**(task.result_json or {}), **result}
    if error is not None:
        task.last_error = error
    task.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(task)
    return task


def list_tasks(db: Session, limit: int = 20) -> list[AgentTask]:
    profile = get_or_create_profile(db)
    return (
        db.query(AgentTask)
        .filter(AgentTask.candidate_profile_id == profile.id)
        .order_by(AgentTask.created_at.desc())
        .limit(limit)
        .all()
    )


def register_worker(
    db: Session,
    worker_id: str,
    *,
    platform: str = "macos",
    meta: Optional[dict[str, Any]] = None,
) -> AgentWorker:
    row = db.query(AgentWorker).filter(AgentWorker.worker_id == worker_id).first()
    if not row:
        row = AgentWorker(worker_id=worker_id, platform=platform, status="online")
        db.add(row)
    row.status = "online"
    row.platform = platform or row.platform
    row.meta_json = meta or {}
    row.last_seen_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    return row


def heartbeat_worker(
    db: Session, worker_id: str, *, status: str = "online", meta: Optional[dict] = None
) -> AgentWorker:
    row = db.query(AgentWorker).filter(AgentWorker.worker_id == worker_id).first()
    if not row:
        return register_worker(db, worker_id, meta=meta)
    row.status = status
    row.last_seen_at = datetime.now(timezone.utc)
    if meta:
        row.meta_json = {**(row.meta_json or {}), **meta}
    db.commit()
    db.refresh(row)
    return row


def list_workers(db: Session) -> list[AgentWorker]:
    return db.query(AgentWorker).order_by(AgentWorker.last_seen_at.desc()).all()


def worker_status_summary(db: Session) -> dict[str, Any]:
    workers = list_workers(db)
    now = datetime.now(timezone.utc)
    online = []
    for w in workers:
        seen = w.last_seen_at
        if seen and seen.tzinfo is None:
            seen = seen.replace(tzinfo=timezone.utc)
        fresh = seen and (now - seen).total_seconds() < 120
        online.append(
            {
                "worker_id": w.worker_id,
                "status": w.status if fresh else "offline",
                "platform": w.platform,
                "last_seen_at": w.last_seen_at.isoformat() if w.last_seen_at else None,
                "meta": w.meta_json or {},
                "fresh": bool(fresh),
            }
        )
    queued = db.query(AgentTask).filter(AgentTask.status == "queued").count()
    running = db.query(AgentTask).filter(AgentTask.status.in_(["claimed", "running", "needs_user"])).count()
    return {
        "workers": online,
        "any_online": any(w["fresh"] for w in online),
        "queued_tasks": queued,
        "active_tasks": running,
    }


def create_verify_tasks(db: Session, limit: int = 10) -> list[AgentTask]:
    """Queue Playwright verify_posting tasks for recent active jobs."""
    profile = get_or_create_profile(db)
    jobs = (
        db.query(Job)
        .filter(Job.status == "active")
        .filter(~Job.canonical_url.ilike("%example.com%"))
        .order_by(Job.last_seen_at.desc())
        .limit(limit)
        .all()
    )
    recent = (
        db.query(AgentTask)
        .filter(
            AgentTask.task_type == "verify_posting",
            AgentTask.status.in_(["queued", "claimed", "running"]),
        )
        .all()
    )
    pending_ids = {(t.payload_json or {}).get("job_id") for t in recent}
    created: list[AgentTask] = []
    for job in jobs:
        if str(job.id) in pending_ids:
            continue
        app_id = _ensure_shell_application(db, profile.id, job)
        task = AgentTask(
            application_id=app_id,
            candidate_profile_id=profile.id,
            task_type="verify_posting",
            status="queued",
            payload_json={
                "job_id": str(job.id),
                "canonical_url": job.canonical_url,
                "job_title": job.job_title,
                "company_name": job.company_name,
            },
        )
        db.add(task)
        created.append(task)
    db.commit()
    for t in created:
        db.refresh(t)
    return created


def _ensure_shell_application(db: Session, profile_id, job: Job):
    app = (
        db.query(Application)
        .filter(Application.job_id == job.id, Application.candidate_profile_id == profile_id)
        .first()
    )
    if app:
        return app.id
    app = Application(
        job_id=job.id,
        candidate_profile_id=profile_id,
        status="DISCOVERED",
        prepared_payload_json={
            "job_title": job.job_title,
            "company_name": job.company_name,
            "canonical_url": job.canonical_url,
            "message": "Created for posting verification.",
        },
    )
    db.add(app)
    db.flush()
    return app.id


def apply_verify_result(db: Session, task_id: UUID, result: dict[str, Any]) -> AgentTask:
    task = update_task(db, task_id, status="done", result=result)
    job_id = (task.payload_json or {}).get("job_id")
    if not job_id:
        return task
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        return task
    interpreted = interpret_playwright_result(result)
    job.qc_json = {**(job.qc_json or {}), "playwright_check": interpreted}
    if not interpreted.get("active"):
        job.status = "expired"
        job.portal_status = "expired"
    db.commit()
    return task
