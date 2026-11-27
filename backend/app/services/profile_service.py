from __future__ import annotations

import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.models.candidate import (
    CandidateProfile,
    Experience,
    ExperienceBullet,
    Resume,
    RoleProfile,
    Skill,
)
from app.schemas.profile import (
    LpaCheckRequest,
    LpaCheckResponse,
    ProfileUpdate,
    RoleProfileIn,
)
from app.services.defaults import DEFAULT_EDUCATION, DEFAULT_ROLE_PROFILES, DEFAULT_SKILLS
from app.utils.lpa import compare_lpa_to_target
from app.utils.resume_text import extract_text


def _load_profile(db: Session) -> CandidateProfile | None:
    return (
        db.query(CandidateProfile)
        .options(
            joinedload(CandidateProfile.skills),
            joinedload(CandidateProfile.experiences).joinedload(Experience.bullets),
            joinedload(CandidateProfile.role_profiles),
            joinedload(CandidateProfile.resumes),
        )
        .order_by(CandidateProfile.created_at.asc())
        .first()
    )


def get_or_create_profile(db: Session) -> CandidateProfile:
    profile = _load_profile(db)
    if profile:
        return profile

    profile = CandidateProfile(
        full_name="",
        email="",
        professional_summary="",
        education_json=list(DEFAULT_EDUCATION),
        preferences_json={
            "default_currency": "INR",
            "salary_unit": "LPA",
        },
    )
    db.add(profile)
    db.flush()

    for skill in DEFAULT_SKILLS:
        db.add(Skill(candidate_profile_id=profile.id, **skill))

    for role in DEFAULT_ROLE_PROFILES:
        db.add(RoleProfile(candidate_profile_id=profile.id, **role))

    db.commit()
    return _load_profile(db)  # type: ignore[return-value]


def update_profile(db: Session, payload: ProfileUpdate) -> CandidateProfile:
    profile = get_or_create_profile(db)
    profile.full_name = payload.full_name
    profile.email = payload.email
    profile.phone = payload.phone
    profile.city = payload.city
    profile.professional_summary = payload.professional_summary
    profile.education_json = payload.education_json
    profile.work_authorization_json = payload.work_authorization_json
    profile.preferences_json = payload.preferences_json

    profile.skills.clear()
    for skill in payload.skills:
        profile.skills.append(Skill(**skill.model_dump()))

    profile.experiences.clear()
    db.flush()
    for exp in payload.experiences:
        data = exp.model_dump(exclude={"bullets"})
        experience = Experience(**data)
        for bullet in exp.bullets:
            experience.bullets.append(ExperienceBullet(**bullet.model_dump()))
        profile.experiences.append(experience)

    db.commit()
    return get_or_create_profile(db)


def upsert_role_profile(
    db: Session, role_id: uuid.UUID | None, payload: RoleProfileIn
) -> RoleProfile:
    profile = get_or_create_profile(db)
    if role_id:
        role = (
            db.query(RoleProfile)
            .filter(
                RoleProfile.id == role_id,
                RoleProfile.candidate_profile_id == profile.id,
            )
            .first()
        )
        if not role:
            raise HTTPException(status_code=404, detail="Role profile not found")
    else:
        role = RoleProfile(candidate_profile_id=profile.id)
        db.add(role)

    for field, value in payload.model_dump().items():
        setattr(role, field, value)

    db.commit()
    db.refresh(role)
    return role


def delete_role_profile(db: Session, role_id: uuid.UUID) -> None:
    profile = get_or_create_profile(db)
    role = (
        db.query(RoleProfile)
        .filter(
            RoleProfile.id == role_id,
            RoleProfile.candidate_profile_id == profile.id,
        )
        .first()
    )
    if not role:
        raise HTTPException(status_code=404, detail="Role profile not found")
    db.delete(role)
    db.commit()


def list_resumes(db: Session) -> list[Resume]:
    profile = get_or_create_profile(db)
    return (
        db.query(Resume)
        .filter(Resume.candidate_profile_id == profile.id)
        .order_by(Resume.created_at.desc())
        .all()
    )


async def upload_resume(
    db: Session,
    file: UploadFile,
    label: str,
    role_slug: str | None,
    is_master: bool,
    link_to_role: bool,
) -> Resume:
    settings = get_settings()
    profile = get_or_create_profile(db)

    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    suffix = Path(file.filename).suffix.lower().lstrip(".")
    if suffix not in {"pdf", "docx", "txt"}:
        raise HTTPException(status_code=400, detail="Only PDF, DOCX, or TXT allowed")

    content = await file.read()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if len(content) > max_bytes:
        raise HTTPException(status_code=400, detail="File too large")

    resume_id = uuid.uuid4()
    dest_dir = settings.storage_path / "resumes"
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"{resume_id}.{suffix}"
    dest.write_bytes(content)

    parsed = extract_text(dest, suffix)
    if is_master:
        db.query(Resume).filter(
            Resume.candidate_profile_id == profile.id,
            Resume.is_master_resume.is_(True),
        ).update({"is_master_resume": False})

    resume = Resume(
        id=resume_id,
        candidate_profile_id=profile.id,
        file_name=file.filename,
        storage_path=str(dest.relative_to(settings.storage_path)),
        file_type=suffix,
        parsed_text=parsed,
        label=label or ("Master" if is_master else file.filename),
        role_slug=role_slug,
        is_master_resume=is_master,
    )
    db.add(resume)
    db.flush()

    if link_to_role and role_slug:
        role = (
            db.query(RoleProfile)
            .filter(
                RoleProfile.candidate_profile_id == profile.id,
                RoleProfile.slug == role_slug,
            )
            .first()
        )
        if role:
            role.resume_id = resume.id

    db.commit()
    db.refresh(resume)
    return resume


def check_lpa(db: Session, payload: LpaCheckRequest) -> LpaCheckResponse:
    profile = get_or_create_profile(db)
    role = (
        db.query(RoleProfile)
        .filter(
            RoleProfile.id == payload.role_profile_id,
            RoleProfile.candidate_profile_id == profile.id,
        )
        .first()
    )
    if not role:
        raise HTTPException(status_code=404, detail="Role profile not found")

    result = compare_lpa_to_target(
        payload.job_description,
        role.target_lpa_min,
        role.target_lpa_max,
        role.accept_below_target,
    )
    resume_label = None
    if role.resume_id:
        resume = db.query(Resume).filter(Resume.id == role.resume_id).first()
        resume_label = resume.label if resume else None

    return LpaCheckResponse(
        status=result.status,
        explanation=result.explanation,
        jd_lpa_min=result.jd_lpa.min_lpa if result.jd_lpa else None,
        jd_lpa_max=result.jd_lpa.max_lpa if result.jd_lpa else None,
        jd_raw_match=result.jd_lpa.raw_match if result.jd_lpa else None,
        target_lpa_min=role.target_lpa_min,
        target_lpa_max=role.target_lpa_max,
        role_name=role.name,
        resume_id=role.resume_id,
        resume_label=resume_label,
    )
