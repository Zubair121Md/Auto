from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.schemas.profile import (
    LpaCheckRequest,
    LpaCheckResponse,
    ProfileOut,
    ProfileUpdate,
    ResumeOut,
    RoleProfileIn,
    RoleProfileOut,
)
from app.services import profile_service

router = APIRouter(prefix="/api/v1", tags=["profile"])


@router.get("/profile", response_model=ProfileOut)
def get_profile(db: Session = Depends(get_db)) -> ProfileOut:
    return profile_service.get_or_create_profile(db)


@router.put("/profile", response_model=ProfileOut)
def put_profile(payload: ProfileUpdate, db: Session = Depends(get_db)) -> ProfileOut:
    return profile_service.update_profile(db, payload)


@router.post("/profile/roles", response_model=RoleProfileOut)
def create_role(payload: RoleProfileIn, db: Session = Depends(get_db)) -> RoleProfileOut:
    return profile_service.upsert_role_profile(db, None, payload)


@router.put("/profile/roles/{role_id}", response_model=RoleProfileOut)
def update_role(
    role_id: UUID, payload: RoleProfileIn, db: Session = Depends(get_db)
) -> RoleProfileOut:
    return profile_service.upsert_role_profile(db, role_id, payload)


@router.delete("/profile/roles/{role_id}")
def delete_role(role_id: UUID, db: Session = Depends(get_db)) -> dict[str, str]:
    profile_service.delete_role_profile(db, role_id)
    return {"status": "deleted"}


@router.get("/resumes", response_model=list[ResumeOut])
def get_resumes(db: Session = Depends(get_db)) -> list[ResumeOut]:
    return profile_service.list_resumes(db)


@router.post("/resumes/upload", response_model=ResumeOut)
async def upload_resume(
    file: UploadFile = File(...),
    label: str = Form("Resume"),
    role_slug: str | None = Form(None),
    is_master: bool = Form(False),
    link_to_role: bool = Form(True),
    db: Session = Depends(get_db),
) -> ResumeOut:
    return await profile_service.upload_resume(
        db,
        file=file,
        label=label,
        role_slug=role_slug or None,
        is_master=is_master,
        link_to_role=link_to_role,
    )


@router.post("/profile/lpa-check", response_model=LpaCheckResponse)
def lpa_check(
    payload: LpaCheckRequest, db: Session = Depends(get_db)
) -> LpaCheckResponse:
    return profile_service.check_lpa(db, payload)
