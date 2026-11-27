from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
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
from app.services import agent_service, rag_memory

router = APIRouter(prefix="/api/v1/agent", tags=["agent"])


@router.post("/answers/suggest", response_model=SuggestAnswerResponse)
def suggest_answer(payload: SuggestAnswerRequest, db: Session = Depends(get_db)):
    result = rag_memory.suggest_answer(db, payload.question)
    return SuggestAnswerResponse(
        answer=result.answer,
        confidence=result.confidence,
        needs_manual=result.needs_manual,
        sources=result.sources,
        matched_memory_id=result.matched_memory_id,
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


@router.post("/tasks", response_model=AgentTaskOut)
def create_task(payload: CreateAssistTaskRequest, db: Session = Depends(get_db)):
    return agent_service.create_assist_task(db, payload.application_id)


@router.get("/tasks", response_model=list[AgentTaskOut])
def list_tasks(db: Session = Depends(get_db)):
    return agent_service.list_tasks(db)


@router.post("/tasks/next", response_model=AgentTaskOut | None)
def next_task(payload: ClaimTaskRequest, db: Session = Depends(get_db)):
    return agent_service.claim_next_task(db, payload.worker_id)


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
