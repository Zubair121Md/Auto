from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.schemas.agent import (
    AgentTaskOut,
    AnswerMemoryOut,
    ClaimTaskRequest,
    CreateAssistTaskRequest,
    SaveAnswerRequest,
    SuggestAnswerRequest,
    SuggestAnswerResponse,
    UpdateTaskRequest,
)
from app.services import agent_service, answer_generator, rag_memory

router = APIRouter(prefix="/api/v1/agent", tags=["agent"])


class WorkerRegisterRequest(BaseModel):
    worker_id: str = "local-mac"
    platform: str = "macos"
    meta: dict = Field(default_factory=dict)


class WorkerHeartbeatRequest(BaseModel):
    worker_id: str = "local-mac"
    status: str = "online"
    meta: dict = Field(default_factory=dict)


class VerifyResultRequest(BaseModel):
    active: bool
    reason: str = ""
    status_code: int | None = None
    title: str | None = None
    final_url: str | None = None


@router.post("/answers/suggest", response_model=SuggestAnswerResponse)
async def suggest_answer(payload: SuggestAnswerRequest, db: Session = Depends(get_db)):
    result = await answer_generator.generate_answer(
        db,
        payload.question,
        job_context=payload.job_context or "",
    )
    return SuggestAnswerResponse(
        answer=result.get("answer") or "",
        confidence=float(result.get("confidence") or 0),
        needs_manual=bool(result.get("needs_manual")),
        sources=result.get("sources") or [],
        matched_memory_id=result.get("matched_memory_id"),
    )


@router.post("/answers", response_model=AnswerMemoryOut)
def save_answer(payload: SaveAnswerRequest, db: Session = Depends(get_db)):
    if not payload.question.strip() or not payload.answer.strip():
        raise HTTPException(status_code=400, detail="question and answer required")
    return rag_memory.save_answer(
        db,
        payload.question,
        payload.answer,
        source=payload.source,
        application_id=payload.application_id,
        tags=payload.tags,
    )


@router.get("/answers", response_model=list[AnswerMemoryOut])
def list_answers(db: Session = Depends(get_db)):
    return rag_memory.list_answers(db)


@router.get("/packet/{application_id}")
def apply_packet(application_id: UUID, db: Session = Depends(get_db)):
    try:
        return rag_memory.build_apply_packet(db, application_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/review/{application_id}")
def application_review(application_id: UUID, db: Session = Depends(get_db)):
    """Full review payload: packet + suggested field map + saved answers."""
    try:
        packet = rag_memory.build_apply_packet(db, application_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    candidate = packet.get("candidate") or {}
    experiences = candidate.get("experiences") or []
    exp_summary = "; ".join(
        f"{e.get('job_title')} @ {e.get('organization')}" for e in experiences[:4]
    ) or None
    field_preview = [
        {"label": "Full name", "value": candidate.get("full_name"), "source": "profile"},
        {"label": "Email", "value": candidate.get("email"), "source": "profile"},
        {"label": "Phone", "value": candidate.get("phone"), "source": "profile"},
        {"label": "City", "value": candidate.get("city"), "source": "profile"},
        {"label": "LinkedIn", "value": candidate.get("linkedin_url"), "source": "profile"},
        {"label": "Summary", "value": candidate.get("summary"), "source": "profile"},
        {"label": "Experience", "value": exp_summary, "source": "profile"},
        {
            "label": "Resume",
            "value": (packet.get("resume") or {}).get("label"),
            "source": "resume",
        },
        {
            "label": "Open form URL",
            "value": (packet.get("job") or {}).get("canonical_url"),
            "source": "job",
        },
    ]
    return {
        "packet": packet,
        "field_preview": field_preview,
        "experiences": experiences,
        "saved_answers": packet.get("saved_answers") or [],
        "policy": packet.get("policy"),
    }


@router.post("/tasks", response_model=AgentTaskOut)
def create_task(payload: CreateAssistTaskRequest, db: Session = Depends(get_db)):
    return agent_service.create_assist_task(db, payload.application_id)


@router.post("/tasks/verify-batch", response_model=list[AgentTaskOut])
def verify_batch(limit: int = 100, db: Session = Depends(get_db)):
    """Auto-queue India posting checks (also runs after crawl/discover). Cap 150."""
    return agent_service.create_verify_tasks(db, limit=min(150, max(1, limit)))


@router.post("/tasks/pilot", response_model=AgentTaskOut)
def pilot_fill(db: Session = Depends(get_db)):
    """Queue a real-site form-fill pilot so you can confirm adapters work."""
    return agent_service.create_pilot_task(db)


@router.get("/tasks", response_model=list[AgentTaskOut])
def list_tasks(db: Session = Depends(get_db)):
    return agent_service.list_tasks(db)


@router.post("/tasks/next", response_model=AgentTaskOut | None)
def next_task(payload: ClaimTaskRequest, db: Session = Depends(get_db)):
    return agent_service.claim_next_task(
        db, payload.worker_id, task_type=payload.task_type
    )


@router.post("/tasks/reclaim-stale")
def reclaim_stale(db: Session = Depends(get_db)):
    n = agent_service.reclaim_stale_tasks(db, older_than_seconds=60)
    return {"reclaimed": n}


@router.post("/tasks/cancel-queued-assist")
def cancel_queued_assist(db: Session = Depends(get_db)):
    """Stop Chrome from picking up leftover auto-queued fill tasks."""
    return agent_service.cancel_queued_assist_tasks(db)


@router.patch("/tasks/{task_id}", response_model=AgentTaskOut)
def patch_task(
    task_id: UUID, payload: UpdateTaskRequest, db: Session = Depends(get_db)
):
    return agent_service.update_task(
        db,
        task_id,
        status=payload.status,
        result=payload.result,
        error=payload.error,
    )


@router.delete("/tasks/{task_id}")
def remove_task(task_id: UUID, db: Session = Depends(get_db)):
    return agent_service.delete_task(db, task_id)


@router.post("/tasks/{task_id}/verify-result", response_model=AgentTaskOut)
def verify_result(
    task_id: UUID, payload: VerifyResultRequest, db: Session = Depends(get_db)
):
    return agent_service.apply_verify_result(db, task_id, payload.model_dump())


@router.post("/workers/register")
def register_worker(payload: WorkerRegisterRequest, db: Session = Depends(get_db)):
    row = agent_service.register_worker(
        db, payload.worker_id, platform=payload.platform, meta=payload.meta
    )
    return {
        "worker_id": row.worker_id,
        "status": row.status,
        "last_seen_at": row.last_seen_at.isoformat(),
    }


@router.post("/workers/heartbeat")
def heartbeat(payload: WorkerHeartbeatRequest, db: Session = Depends(get_db)):
    row = agent_service.heartbeat_worker(
        db, payload.worker_id, status=payload.status, meta=payload.meta
    )
    return {
        "worker_id": row.worker_id,
        "status": row.status,
        "last_seen_at": row.last_seen_at.isoformat(),
    }


@router.get("/workers/status")
def workers_status(db: Session = Depends(get_db)):
    return agent_service.worker_status_summary(db)
