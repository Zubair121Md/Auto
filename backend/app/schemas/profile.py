from __future__ import annotations

from datetime import date, datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class SkillIn(BaseModel):
    name: str
    category: str = "general"
    proficiency: str = "intermediate"
    years_used: Optional[float] = None
    last_used: Optional[str] = None


class SkillOut(SkillIn):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class ExperienceBulletIn(BaseModel):
    bullet_text: str
    evidence_note: str = ""
    approved_for_resume: bool = False
    metrics_user_confirmed: bool = False


class ExperienceBulletOut(ExperienceBulletIn):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class ExperienceIn(BaseModel):
    organization: str
    job_title: str
    employment_type: str = "full_time"
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    description: str = ""
    verified: bool = False
    bullets: list[ExperienceBulletIn] = Field(default_factory=list)


class ExperienceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization: str
    job_title: str
    employment_type: str
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    description: str
    verified: bool
    bullets: list[ExperienceBulletOut] = Field(default_factory=list)


class RoleProfileIn(BaseModel):
    name: str
    slug: str
    priority: int = 100
    is_enabled: bool = True
    target_lpa_min: Optional[float] = None
    target_lpa_max: Optional[float] = None
    accept_below_target: bool = False
    locations_json: list[Any] = Field(default_factory=list)
    work_modes_json: list[Any] = Field(default_factory=list)
    employment_types_json: list[Any] = Field(default_factory=list)
    experience_level: str = "entry"
    required_skills_json: list[Any] = Field(default_factory=list)
    preferred_skills_json: list[Any] = Field(default_factory=list)
    must_have_keywords_json: list[Any] = Field(default_factory=list)
    exclude_keywords_json: list[Any] = Field(default_factory=list)
    notes: str = ""
    resume_id: Optional[UUID] = None


class RoleProfileOut(RoleProfileIn):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    created_at: datetime
    updated_at: datetime


class ProfileUpdate(BaseModel):
    full_name: str = ""
    email: str = ""
    phone: Optional[str] = None
    city: Optional[str] = None
    professional_summary: str = ""
    education_json: list[Any] = Field(default_factory=list)
    work_authorization_json: dict[str, Any] = Field(default_factory=dict)
    preferences_json: dict[str, Any] = Field(default_factory=dict)
    skills: list[SkillIn] = Field(default_factory=list)
    experiences: list[ExperienceIn] = Field(default_factory=list)


class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    full_name: str
    email: str
    phone: Optional[str] = None
    city: Optional[str] = None
    professional_summary: str
    education_json: list[Any]
    work_authorization_json: dict[str, Any]
    preferences_json: dict[str, Any]
    skills: list[SkillOut] = Field(default_factory=list)
    experiences: list[ExperienceOut] = Field(default_factory=list)
    role_profiles: list[RoleProfileOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class ResumeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    file_name: str
    file_type: str
    label: str
    role_slug: Optional[str] = None
    is_master_resume: bool
    parsed_text: str
    created_at: datetime


class LpaCheckRequest(BaseModel):
    role_profile_id: UUID
    job_description: str


class LpaCheckResponse(BaseModel):
    status: str
    explanation: str
    jd_lpa_min: Optional[float] = None
    jd_lpa_max: Optional[float] = None
    jd_raw_match: Optional[str] = None
    target_lpa_min: Optional[float] = None
    target_lpa_max: Optional[float] = None
    role_name: str
    resume_id: Optional[UUID] = None
    resume_label: Optional[str] = None
