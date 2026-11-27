import uuid
from datetime import date, datetime
from typing import Any, Optional

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base


class CandidateProfile(Base):
    __tablename__ = "candidate_profiles"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    full_name: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    phone: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    city: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    professional_summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    education_json: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, default=list
    )
    work_authorization_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict
    )
    preferences_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    skills: Mapped[list["Skill"]] = relationship(
        back_populates="candidate", cascade="all, delete-orphan"
    )
    experiences: Mapped[list["Experience"]] = relationship(
        back_populates="candidate", cascade="all, delete-orphan"
    )
    role_profiles: Mapped[list["RoleProfile"]] = relationship(
        back_populates="candidate", cascade="all, delete-orphan"
    )
    resumes: Mapped[list["Resume"]] = relationship(
        back_populates="candidate", cascade="all, delete-orphan"
    )


class Skill(Base):
    __tablename__ = "skills"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("candidate_profiles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(80), nullable=False, default="general")
    proficiency: Mapped[str] = mapped_column(
        String(40), nullable=False, default="intermediate"
    )
    years_used: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    last_used: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)

    candidate: Mapped["CandidateProfile"] = relationship(back_populates="skills")


class Experience(Base):
    __tablename__ = "experiences"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("candidate_profiles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    organization: Mapped[str] = mapped_column(String(200), nullable=False)
    job_title: Mapped[str] = mapped_column(String(200), nullable=False)
    employment_type: Mapped[str] = mapped_column(
        String(40), nullable=False, default="full_time"
    )
    start_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    end_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    candidate: Mapped["CandidateProfile"] = relationship(back_populates="experiences")
    bullets: Mapped[list["ExperienceBullet"]] = relationship(
        back_populates="experience", cascade="all, delete-orphan"
    )


class ExperienceBullet(Base):
    __tablename__ = "experience_bullets"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    experience_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("experiences.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    bullet_text: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    approved_for_resume: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    metrics_user_confirmed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )

    experience: Mapped["Experience"] = relationship(back_populates="bullets")


class RoleProfile(Base):
    """One search/apply persona: e.g. Business Analyst vs Python Developer.

    Each role has its own target LPA band, requirements, and linked resume variant.
    """

    __tablename__ = "role_profiles"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("candidate_profiles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), nullable=False)
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    # Target compensation in LPA (Lakhs Per Annum, INR)
    target_lpa_min: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    target_lpa_max: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    accept_below_target: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )

    locations_json: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, default=list
    )
    work_modes_json: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, default=list
    )
    employment_types_json: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, default=list
    )
    experience_level: Mapped[str] = mapped_column(
        String(40), nullable=False, default="entry"
    )
    required_skills_json: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, default=list
    )
    preferred_skills_json: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, default=list
    )
    must_have_keywords_json: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, default=list
    )
    exclude_keywords_json: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, default=list
    )
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")

    resume_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("resumes.id", ondelete="SET NULL"),
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    candidate: Mapped["CandidateProfile"] = relationship(back_populates="role_profiles")
    resume: Mapped[Optional["Resume"]] = relationship(
        back_populates="role_profiles", foreign_keys=[resume_id]
    )


class Resume(Base):
    __tablename__ = "resumes"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    candidate_profile_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("candidate_profiles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    storage_path: Mapped[str] = mapped_column(String(500), nullable=False)
    file_type: Mapped[str] = mapped_column(String(20), nullable=False)
    parsed_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    label: Mapped[str] = mapped_column(String(120), nullable=False, default="Master")
    role_slug: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    is_master_resume: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    candidate: Mapped["CandidateProfile"] = relationship(back_populates="resumes")
    role_profiles: Mapped[list["RoleProfile"]] = relationship(
        back_populates="resume", foreign_keys="RoleProfile.resume_id"
    )
