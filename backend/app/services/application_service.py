from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session, joinedload

from app.models.application import Application, ApplicationEvent, PreferenceMemory
from app.models.job import Job
from app.services.profile_service import get_or_create_profile

VALID_STATUSES = {
    "DISCOVERED",
    "SAVED",
    "MATCHED",
    "PREPARATION_PENDING",
    "DOCUMENTS_READY",
    "USER_REVIEW",
    "READY_TO_APPLY",
    "SUBMITTED_BY_USER",
    "ASSESSMENT",
    "INTERVIEW",
    "REJECTED",
    "OFFER",
    "WITHDRAWN",
}


def _add_event(
    db: Session,
    application: Application,
    event_type: str,
    description: str,
    metadata: dict | None = None,
) -> None:
    db.add(
        ApplicationEvent(
            application_id=application.id,
            event_type=event_type,
            description=description,
            metadata_json=metadata or {},
        )
    )


def prepare_application(db: Session, job_id: UUID, notes: str = "") -> Application:
    profile = get_or_create_profile(db)
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    prefs = (
        db.query(PreferenceMemory)
        .filter(PreferenceMemory.candidate_profile_id == profile.id)
        .all()
    )
    learned = {p.key: p.value_json for p in prefs}

    payload = {
        "job_title": job.job_title,
        "company_name": job.company_name,
        "canonical_url": job.canonical_url,
        "matched_role": job.matched_role_name,
        "matched_role_slug": job.matched_role_slug,
        "match_score": job.match_score,
        "lpa_fit_status": job.lpa_fit_status,
        "lpa_fit_explanation": job.lpa_fit_explanation,
        "experience_min": job.experience_min,
        "experience_max": job.experience_max,
        "learned_preferences": learned,
        "agent_stage": "QUEUED",
        "open_form_url": job.canonical_url,
        "message": (
            "Application prepared and in queue. Approve, then Assist apply — "
            "local agent fills and stops before submit. Nothing has been submitted yet."
        ),
    }

    existing = (
        db.query(Application)
        .filter(
            Application.job_id == job_id,
            Application.candidate_profile_id == profile.id,
        )
        .first()
    )
    # Upgrade verify-shell DISCOVERED rows (or refresh stale prepares)
    if existing:
        if existing.status in {"DISCOVERED", "SAVED", "MATCHED"} or not (
            existing.prepared_payload_json or {}
        ).get("job_title"):
            existing.status = "USER_REVIEW"
            existing.resume_id = job.matched_resume_id or existing.resume_id
            if notes:
                existing.notes = notes
            existing.prepared_payload_json = {
                **(existing.prepared_payload_json or {}),
                **payload,
            }
            _add_event(
                db,
                existing,
                "PREPARED",
                "Application prepared from listing (upgraded verify shell).",
                {"status": "USER_REVIEW"},
            )
            job.user_state = "interested"
            db.commit()
            return get_application(db, existing.id)
        return existing

    app = Application(
        job_id=job.id,
        candidate_profile_id=profile.id,
        status="USER_REVIEW",
        resume_id=job.matched_resume_id,
        notes=notes,
        prepared_payload_json=payload,
    )
    db.add(app)
    db.flush()
    _add_event(
        db,
        app,
        "PREPARED",
        "Application prepared and waiting in queue before assist/submit.",
        {"status": "USER_REVIEW"},
    )
    job.user_state = "interested"
    db.commit()
    return get_application(db, app.id)


def list_applications(db: Session) -> list[Application]:
    profile = get_or_create_profile(db)
    return (
        db.query(Application)
        .options(joinedload(Application.events))
        .filter(Application.candidate_profile_id == profile.id)
        .order_by(Application.updated_at.desc())
        .all()
    )


def get_application(db: Session, application_id: UUID) -> Application:
    profile = get_or_create_profile(db)
    app = (
        db.query(Application)
        .options(joinedload(Application.events))
        .filter(
            Application.id == application_id,
            Application.candidate_profile_id == profile.id,
        )
        .first()
    )
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")
    return app


def update_application(
    db: Session,
    application_id: UUID,
    *,
    status: str | None = None,
    notes: str | None = None,
    user_edits: dict | None = None,
    external_confirmation_id: str | None = None,
) -> Application:
    app = get_application(db, application_id)

    if status:
        status = status.upper()
        if status not in VALID_STATUSES:
            raise HTTPException(status_code=400, detail=f"Invalid status: {status}")

        # Approval gate
        if status == "SUBMITTED_BY_USER" and app.status not in {
            "READY_TO_APPLY",
            "USER_REVIEW",
            "DOCUMENTS_READY",
            "MATCHED",
            "SAVED",
        }:
            raise HTTPException(
                status_code=400,
                detail="Approve or move to Manual entry first, then mark submitted.",
            )
        if status == "READY_TO_APPLY":
            _add_event(
                db,
                app,
                "APPROVED",
                "You approved. Ready to upload/submit on the original listing.",
            )
        if status == "SUBMITTED_BY_USER":
            app.applied_at = datetime.now(timezone.utc)
            _add_event(
                db,
                app,
                "SUBMITTED",
                "Marked as submitted by you. ApplyPilot did not auto-send.",
                {"confirmation": external_confirmation_id},
            )
        app.status = status

    if notes is not None:
        app.notes = notes
    if user_edits is not None:
        app.user_edits_json = {**(app.user_edits_json or {}), **user_edits}
        # Learn from edits for later applications
        profile = get_or_create_profile(db)
        for key, value in user_edits.items():
            mem = (
                db.query(PreferenceMemory)
                .filter(
                    PreferenceMemory.candidate_profile_id == profile.id,
                    PreferenceMemory.key == key,
                )
                .first()
            )
            payload = value if isinstance(value, dict) else {"value": value}
            if mem:
                mem.value_json = payload
                mem.source_application_id = app.id
            else:
                db.add(
                    PreferenceMemory(
                        candidate_profile_id=profile.id,
                        key=key,
                        value_json=payload,
                        source_application_id=app.id,
                    )
                )
        _add_event(db, app, "EDIT_LEARNED", "Saved your edits as preferences for later apps.")

    if external_confirmation_id is not None:
        app.external_confirmation_id = external_confirmation_id

    db.commit()
    return get_application(db, application_id)


def mark_manual_entry(db: Session, application_id: UUID) -> Application:
    """Put an application in the Manual entry bucket for you to fill on-site."""
    app = get_application(db, application_id)
    if app.status == "SUBMITTED_BY_USER":
        raise HTTPException(status_code=400, detail="Already submitted")
    if app.status == "WITHDRAWN":
        raise HTTPException(status_code=400, detail="Application withdrawn")

    payload = dict(app.prepared_payload_json or {})
    prior = payload.get("agent_result") if isinstance(payload.get("agent_result"), dict) else {}
    filled = prior.get("filled") if isinstance(prior, dict) else None
    payload["agent_stage"] = "MANUAL_ENTRY"
    payload["message"] = (
        "Manual entry — open the listing, fill (or finish) the form yourself, then mark submitted."
    )
    if filled:
        payload["message"] = (
            "Manual entry — agent partially filled some fields. Finish on the company site, then mark submitted."
        )
    app.prepared_payload_json = payload
    if app.status in {"DISCOVERED", "SAVED", "MATCHED", "PREPARATION_PENDING", "USER_REVIEW"}:
        app.status = "READY_TO_APPLY"
    _add_event(
        db,
        app,
        "MANUAL_ENTRY",
        "Moved to Manual entry tab for you to fill on the company site.",
        {"filled_count": len(filled) if isinstance(filled, list) else 0},
    )
    db.commit()
    return get_application(db, application_id)


def prepare_manual_entry(db: Session, job_id: UUID, notes: str = "") -> Application:
    """Prepare from a job and park it in Manual entry (no local-agent queue)."""
    app = prepare_application(db, job_id, notes=notes or "Manual entry from Jobs")
    return mark_manual_entry(db, app.id)
