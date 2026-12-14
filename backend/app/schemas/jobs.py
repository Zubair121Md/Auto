from __future__ import annotations

from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ManualImportRequest(BaseModel):
    url: str = ""
    job_title: str = ""
    company_name: str = ""
    location: str = ""
    description_text: str = ""


class JobSearchRequest(BaseModel):
    source: str = "all"
    query: str = ""
    category: str = ""
    limit: int = Field(default=25, ge=1, le=100)
    sources: str = ""  # comma list when source=all


class JobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    source_name: str
    source_job_id: Optional[str] = None
    canonical_url: str
    company_name: str
    job_title: str
    location: str
    work_mode: str
    employment_type: str
    experience_min: Optional[int] = None
    experience_max: Optional[int] = None
    salary_min: Optional[float] = None
    salary_max: Optional[float] = None
    salary_currency: Optional[str] = None
    salary_unit: Optional[str] = None
    lpa_min: Optional[float] = None
    lpa_max: Optional[float] = None
    description_text: str = ""
    posted_at: Optional[datetime] = None
    first_seen_at: datetime
    last_seen_at: datetime
    status: str
    user_state: str
    matched_role_slug: Optional[str] = None
    matched_role_name: Optional[str] = None
    matched_resume_id: Optional[UUID] = None
    lpa_fit_status: Optional[str] = None
    lpa_fit_explanation: Optional[str] = None
    match_score: Optional[float] = None
    match_explanation: Optional[str] = None
    portal_status: str = "discovered"
    extracted_json: dict[str, Any] = Field(default_factory=dict)
    qc_json: dict[str, Any] = Field(default_factory=dict)
    employer_board_id: Optional[UUID] = None
    published_at: Optional[datetime] = None


class JobSearchResult(BaseModel):
    created: int
    updated: int
    jobs: list[JobOut]
    message: Optional[str] = None
    per_source: Optional[dict[str, Any]] = None
    errors: Optional[list[str]] = None


class JobStateRequest(BaseModel):
    state: str


class SourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    source_name: str
    display_name: str
    access_method: str
    status: str
    permission_review_status: str
    enabled: bool
    base_url: Optional[str] = None
    reason: str
    configuration_json: dict[str, Any]
