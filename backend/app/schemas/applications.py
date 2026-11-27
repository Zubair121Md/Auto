from __future__ import annotations

from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ApplicationPrepareRequest(BaseModel):
    job_id: UUID
    notes: str = ""


class ApplicationUpdateRequest(BaseModel):
    status: Optional[str] = None
    notes: Optional[str] = None
    user_edits: Optional[dict[str, Any]] = None
    external_confirmation_id: Optional[str] = None


class ApplicationEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    event_type: str
    event_date: datetime
    description: str
    metadata_json: dict[str, Any] = Field(default_factory=dict)


class ApplicationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    job_id: UUID
    status: str
    applied_at: Optional[datetime] = None
    resume_id: Optional[UUID] = None
    notes: str
    next_follow_up_at: Optional[datetime] = None
    prepared_payload_json: dict[str, Any] = Field(default_factory=dict)
    user_edits_json: dict[str, Any] = Field(default_factory=dict)
    external_confirmation_id: Optional[str] = None
    events: list[ApplicationEventOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
