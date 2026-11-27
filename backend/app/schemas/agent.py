from __future__ import annotations

from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class SuggestAnswerRequest(BaseModel):
    question: str
    job_context: str = ""


class SuggestAnswerResponse(BaseModel):
    answer: str
    confidence: float
    needs_manual: bool
    sources: list[dict[str, Any]] = Field(default_factory=list)
    matched_memory_id: Optional[str] = None


class SaveAnswerRequest(BaseModel):
    question: str
    answer: str
    application_id: Optional[UUID] = None
    source: str = "manual"
    tags: list[str] = Field(default_factory=list)


class AnswerMemoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    question_raw: str
    question_normalized: str
    answer: str
    source: str
    tags_json: list[Any] = Field(default_factory=list)
    times_used: int
    source_application_id: Optional[UUID] = None
    created_at: datetime
    updated_at: datetime


class CreateAssistTaskRequest(BaseModel):
    application_id: UUID


class AgentTaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    application_id: UUID
    task_type: str
    status: str
    worker_id: Optional[str] = None
    payload_json: dict[str, Any] = Field(default_factory=dict)
    result_json: dict[str, Any] = Field(default_factory=dict)
    last_error: str = ""
    created_at: datetime
    updated_at: datetime


class ClaimTaskRequest(BaseModel):
    worker_id: str = "local-mac"
    task_type: Optional[str] = None  # verify_posting | assist_apply | None=any


class UpdateTaskRequest(BaseModel):
    status: Optional[str] = None
    result: Optional[dict[str, Any]] = None
    error: Optional[str] = None
