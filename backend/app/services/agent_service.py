from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.agent import AgentTask
from app.models.application import Application
from app.services.profile_service import get_or_create_profile
from app.services import rag_memory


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
        return None
    task.status = "claimed"
    task.worker_id = worker_id
    task.updated_at = datetime.now(timezone.utc)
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
