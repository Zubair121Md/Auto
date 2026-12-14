from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.schemas.applications import (
    ApplicationOut,
    ApplicationPrepareRequest,
    ApplicationUpdateRequest,
)
from app.services import application_service

router = APIRouter(prefix="/api/v1", tags=["applications"])


@router.post("/applications/prepare", response_model=ApplicationOut)
def prepare(payload: ApplicationPrepareRequest, db: Session = Depends(get_db)) -> ApplicationOut:
    return application_service.prepare_application(db, payload.job_id, payload.notes)


@router.post("/applications/prepare-manual", response_model=ApplicationOut)
def prepare_manual(
    payload: ApplicationPrepareRequest, db: Session = Depends(get_db)
) -> ApplicationOut:
    """Prepare a job and send it straight to Manual entry (you fill on-site)."""
    return application_service.prepare_manual_entry(db, payload.job_id, payload.notes)


@router.get("/applications", response_model=list[ApplicationOut])
def list_apps(db: Session = Depends(get_db)) -> list[ApplicationOut]:
    return application_service.list_applications(db)


@router.get("/applications/{application_id}", response_model=ApplicationOut)
def get_app(application_id: UUID, db: Session = Depends(get_db)) -> ApplicationOut:
    return application_service.get_application(db, application_id)


@router.patch("/applications/{application_id}", response_model=ApplicationOut)
def patch_app(
    application_id: UUID,
    payload: ApplicationUpdateRequest,
    db: Session = Depends(get_db),
) -> ApplicationOut:
    return application_service.update_application(
        db,
        application_id,
        status=payload.status,
        notes=payload.notes,
        user_edits=payload.user_edits,
        external_confirmation_id=payload.external_confirmation_id,
    )


@router.post("/applications/{application_id}/approve", response_model=ApplicationOut)
def approve(application_id: UUID, db: Session = Depends(get_db)) -> ApplicationOut:
    return application_service.update_application(
        db, application_id, status="READY_TO_APPLY"
    )


@router.post("/applications/{application_id}/mark-submitted", response_model=ApplicationOut)
def mark_submitted(
    application_id: UUID, db: Session = Depends(get_db)
) -> ApplicationOut:
    return application_service.update_application(
        db, application_id, status="SUBMITTED_BY_USER"
    )


@router.post("/applications/{application_id}/manual-entry", response_model=ApplicationOut)
def manual_entry(
    application_id: UUID, db: Session = Depends(get_db)
) -> ApplicationOut:
    """Move this application into the Manual entry tab."""
    return application_service.mark_manual_entry(db, application_id)
