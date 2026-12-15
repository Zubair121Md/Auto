from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.agent import AgentTask, AgentWorker
from app.models.application import Application
from app.models.job import Job
from app.services.profile_service import get_or_create_profile
from app.services import rag_memory
from app.services.posting_status import interpret_playwright_result


def create_assist_task(db: Session, application_id: UUID) -> AgentTask:
    profile = get_or_create_profile(db)
    app = (
        db.query(Application)
        .filter(
            Application.id == application_id,
            Application.candidate_profile_id == profile.id,
        )
        .first()
    )
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")

    existing = (
        db.query(AgentTask)
        .filter(
            AgentTask.application_id == application_id,
            AgentTask.status.in_(["queued", "claimed", "running", "needs_user"]),
        )
        .first()
    )
    if existing:
        return existing

    try:
        packet = rag_memory.build_apply_packet(db, application_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    url = (packet.get("job") or {}).get("canonical_url") or ""
    if not url or "example.com" in url or url == "about:blank":
        raise HTTPException(
            status_code=400,
            detail="Application has no real listing URL for the local agent to open.",
        )

    task = AgentTask(
        application_id=app.id,
        candidate_profile_id=profile.id,
        task_type="assist_apply",
        status="queued",
        payload_json=packet,
    )
    db.add(task)
    app.prepared_payload_json = {
        **(app.prepared_payload_json or {}),
        "agent_stage": "QUEUED_FOR_ASSIST",
        "agent_task_id": None,
        "open_form_url": url,
        "message": "Queued for local agent form fill — stops before submit.",
    }
    db.commit()
    db.refresh(task)
    return task


def create_pilot_task(db: Session) -> AgentTask:
    """Queue a real-site fill pilot (Greenhouse demo board) to prove adapters work."""
    profile = get_or_create_profile(db)
    # Prefer a verified active job already in DB; else Stripe Greenhouse public board
    job = (
        db.query(Job)
        .filter(
            Job.status != "expired",
            Job.canonical_url.ilike("%greenhouse%"),
            ~Job.canonical_url.ilike("%example.com%"),
        )
        .order_by(Job.match_score.desc().nullslast())
        .first()
    )
    if job:
        app_id = _ensure_shell_application(db, profile.id, job)
        app = db.query(Application).filter(Application.id == app_id).first()
        if app and app.status == "DISCOVERED":
            from app.services.application_service import prepare_application

            app = prepare_application(db, job.id, notes="Pilot fill test")
            app_id = app.id
        return create_assist_task(db, app_id)

    # Synthetic pilot application pointing at a public Greenhouse listing
    from uuid import uuid4

    pilot_url = "https://boards.greenhouse.io/stripe"
    existing_job = (
        db.query(Job).filter(Job.canonical_url == pilot_url).first()
    )
    if not existing_job:
        existing_job = Job(
            id=uuid4(),
            job_title="Pilot fill test (Stripe careers)",
            company_name="Stripe",
            location="Remote / India",
            description_text="ApplyPilot local-agent pilot — open Apply and fill known fields.",
            canonical_url=pilot_url,
            source_name="pilot",
            source_job_id="pilot-stripe-boards",
            status="active",
            qc_json={
                "listing_verified": True,
                "playwright_check": {"active": True, "method": "pilot"},
            },
        )
        db.add(existing_job)
        db.flush()
    app_id = _ensure_shell_application(db, profile.id, existing_job)
    from app.services.application_service import prepare_application

    app = prepare_application(db, existing_job.id, notes="Pilot fill test")
    return create_assist_task(db, app.id)


def reclaim_stale_tasks(db: Session, *, older_than_seconds: int = 90) -> int:
    """Return stuck claimed/running tasks to queued so the worker can move on."""
    cutoff = datetime.now(timezone.utc).timestamp() - older_than_seconds
    stale = (
        db.query(AgentTask)
        .filter(AgentTask.status.in_(["claimed", "running"]))
        .all()
    )
    n = 0
    for task in stale:
        updated = task.updated_at
        if updated and updated.tzinfo is None:
            updated = updated.replace(tzinfo=timezone.utc)
        if not updated or updated.timestamp() > cutoff:
            continue
        # Assist apply may legitimately stay open while user reviews — only reclaim verify
        if task.task_type == "assist_apply" and task.status == "running":
            continue
        task.status = "queued"
        task.worker_id = None
        task.last_error = "reclaimed_stale"
        task.updated_at = datetime.now(timezone.utc)
        n += 1
    if n:
        db.commit()
    return n


def delete_task(db: Session, task_id: UUID) -> dict[str, str]:
    profile = get_or_create_profile(db)
    task = (
        db.query(AgentTask)
        .filter(AgentTask.id == task_id, AgentTask.candidate_profile_id == profile.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    db.delete(task)
    db.commit()
    return {"status": "deleted", "id": str(task_id)}


def cancel_queued_assist_tasks(db: Session) -> dict[str, int]:
    """Drop auto-queued assist tasks so Chrome stops opening on its own."""
    profile = get_or_create_profile(db)
    tasks = (
        db.query(AgentTask)
        .filter(
            AgentTask.candidate_profile_id == profile.id,
            AgentTask.task_type == "assist_apply",
            AgentTask.status.in_(["queued", "claimed"]),
        )
        .all()
    )
    n = 0
    for task in tasks:
        task.status = "cancelled"
        task.last_error = "cancelled_auto_queue"
        task.worker_id = None
        task.updated_at = datetime.now(timezone.utc)
        n += 1
    if n:
        db.commit()
    return {"cancelled": n}


def claim_next_task(
    db: Session, worker_id: str, *, task_type: Optional[str] = None
) -> Optional[AgentTask]:
    profile = get_or_create_profile(db)
    reclaim_stale_tasks(db, older_than_seconds=90)
    q = db.query(AgentTask).filter(
        AgentTask.candidate_profile_id == profile.id,
        AgentTask.status == "queued",
    )
    if task_type:
        q = q.filter(AgentTask.task_type == task_type)
        task = q.order_by(AgentTask.created_at.asc()).first()
    else:
        # Prefer fast verify_posting tasks first so Jobs fill quickly
        task = (
            q.filter(AgentTask.task_type == "verify_posting")
            .order_by(AgentTask.created_at.asc())
            .first()
        )
        if not task:
            task = q.order_by(AgentTask.created_at.asc()).first()
    if not task:
        heartbeat_worker(db, worker_id, status="online")
        return None
    task.status = "claimed"
    task.worker_id = worker_id
    task.updated_at = datetime.now(timezone.utc)
    row = db.query(AgentWorker).filter(AgentWorker.worker_id == worker_id).first()
    if not row:
        row = AgentWorker(worker_id=worker_id, platform="macos", status="busy")
        db.add(row)
    row.status = "busy"
    row.last_seen_at = datetime.now(timezone.utc)
    row.meta_json = {"task_id": str(task.id), "task_type": task.task_type}
    db.commit()
    db.refresh(task)
    return task


def update_task(
    db: Session,
    task_id: UUID,
    *,
    status: Optional[str] = None,
    result: Optional[dict[str, Any]] = None,
    error: Optional[str] = None,
) -> AgentTask:
    profile = get_or_create_profile(db)
    task = (
        db.query(AgentTask)
        .filter(AgentTask.id == task_id, AgentTask.candidate_profile_id == profile.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if status:
        task.status = status
    if result is not None:
        task.result_json = {**(task.result_json or {}), **result}
    if error is not None:
        task.last_error = error
    task.updated_at = datetime.now(timezone.utc)

    # Keep Applications list in sync with assist progress
    if task.task_type == "assist_apply" and status in {
        "running",
        "awaiting_approval",
        "done",
        "failed",
        "needs_user",
    }:
        app = db.query(Application).filter(Application.id == task.application_id).first()
        if app and app.status not in {"SUBMITTED_BY_USER", "WITHDRAWN"}:
            job = db.query(Job).filter(Job.id == app.job_id).first()
            form_url = (
                (result or {}).get("final_url")
                or (result or {}).get("open_form_url")
                or (job.canonical_url if job else None)
                or (app.prepared_payload_json or {}).get("canonical_url")
            )
            prev_stage = (app.prepared_payload_json or {}).get("agent_stage")
            filled_list = (result or {}).get("filled") if isinstance(result, dict) else None
            if filled_list is None:
                filled_list = (task.result_json or {}).get("filled") or []
            if not isinstance(filled_list, list):
                filled_list = []
            really_filled = len(filled_list) > 0

            if status == "awaiting_approval" and really_filled:
                app.status = "READY_TO_APPLY"
                stage = "AWAITING_YOUR_SUBMIT"
            elif status == "awaiting_approval" and not really_filled:
                # Worker should send needs_user, but guard against false "Filled"
                stage = "NEEDS_USER"
            elif status == "running":
                stage = "BROWSER_OPENED"
            elif status == "needs_user":
                stage = "NEEDS_USER"
            elif status == "done" and prev_stage == "AWAITING_YOUR_SUBMIT":
                stage = "AWAITING_YOUR_SUBMIT"
            elif status == "failed":
                stage = "FAILED"
            else:
                stage = prev_stage or status
            msg = (app.prepared_payload_json or {}).get("message")
            if status == "awaiting_approval" and really_filled:
                msg = (
                    "Local agent filled the form and stopped before submit. "
                    "Open the form, review, submit yourself, then mark submitted here."
                )
            elif status == "needs_user" or (status == "awaiting_approval" and not really_filled):
                msg = (
                    (result or {}).get("message")
                    if isinstance(result, dict)
                    else None
                ) or (
                    "Form was not filled (likely still on the job description). "
                    "Open the listing, click Apply, then re-queue assist."
                )
            app.prepared_payload_json = {
                **(app.prepared_payload_json or {}),
                "agent_stage": stage,
                "agent_task_id": str(task.id),
                "agent_status": status if really_filled or status != "awaiting_approval" else "needs_user",
                "agent_result": result or task.result_json,
                "open_form_url": form_url,
                "message": msg,
            }
            if status == "awaiting_approval" and really_filled:
                app.notes = (
                    (app.notes or "")
                    + ("\n" if app.notes else "")
                    + "Local agent filled fields — open form link to finish submit."
                ).strip()
            elif status == "needs_user" or (status == "awaiting_approval" and not really_filled):
                app.notes = (
                    (app.notes or "")
                    + ("\n" if app.notes else "")
                    + "Assist did not fill fields — open listing and click Apply yourself."
                ).strip()

    db.commit()
    db.refresh(task)
    return task


def list_tasks(db: Session, limit: int = 20) -> list[AgentTask]:
    profile = get_or_create_profile(db)
    return (
        db.query(AgentTask)
        .filter(AgentTask.candidate_profile_id == profile.id)
        .order_by(AgentTask.created_at.desc())
        .limit(limit)
        .all()
    )


def register_worker(
    db: Session,
    worker_id: str,
    *,
    platform: str = "macos",
    meta: Optional[dict[str, Any]] = None,
) -> AgentWorker:
    row = db.query(AgentWorker).filter(AgentWorker.worker_id == worker_id).first()
    if not row:
        row = AgentWorker(worker_id=worker_id, platform=platform, status="online")
        db.add(row)
    row.status = "online"
    row.platform = platform or row.platform
    row.meta_json = meta or {}
    row.last_seen_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    return row


def heartbeat_worker(
    db: Session, worker_id: str, *, status: str = "online", meta: Optional[dict] = None
) -> AgentWorker:
    row = db.query(AgentWorker).filter(AgentWorker.worker_id == worker_id).first()
    if not row:
        return register_worker(db, worker_id, meta=meta)
    row.status = status
    row.last_seen_at = datetime.now(timezone.utc)
    if meta:
        row.meta_json = {**(row.meta_json or {}), **meta}
    db.commit()
    db.refresh(row)
    return row


def list_workers(db: Session) -> list[AgentWorker]:
    return db.query(AgentWorker).order_by(AgentWorker.last_seen_at.desc()).all()


def worker_status_summary(db: Session) -> dict[str, Any]:
    workers = list_workers(db)
    now = datetime.now(timezone.utc)
    online = []
    for w in workers:
        seen = w.last_seen_at
        if seen and seen.tzinfo is None:
            seen = seen.replace(tzinfo=timezone.utc)
        fresh = seen and (now - seen).total_seconds() < 120
        online.append(
            {
                "worker_id": w.worker_id,
                "status": w.status if fresh else "offline",
                "platform": w.platform,
                "last_seen_at": w.last_seen_at.isoformat() if w.last_seen_at else None,
                "meta": w.meta_json or {},
                "fresh": bool(fresh),
            }
        )
    def _queue(task_type: str) -> list[dict[str, Any]]:
        rows = (
            db.query(AgentTask)
            .filter(
                AgentTask.task_type == task_type,
                AgentTask.status.in_(
                    ["queued", "claimed", "running", "needs_user", "awaiting_approval"]
                ),
            )
            .order_by(AgentTask.created_at.asc())
            .limit(25)
            .all()
        )
        return [_task_activity_row(t) for t in rows]

    check_queue = _queue("verify_posting")
    apply_queue = _queue("assist_apply")
    queued = db.query(AgentTask).filter(AgentTask.status == "queued").count()
    running = db.query(AgentTask).filter(
        AgentTask.status.in_(["claimed", "running", "needs_user", "awaiting_approval"])
    ).count()
    recent = (
        db.query(AgentTask)
        .order_by(AgentTask.updated_at.desc())
        .limit(20)
        .all()
    )
    activity = [_task_activity_row(t) for t in recent]
    current = next(
        (
            a
            for a in activity
            if a["status"] in {"claimed", "running", "needs_user", "awaiting_approval"}
        ),
        None,
    )
    return {
        "workers": online,
        "any_online": any(w["fresh"] for w in online),
        "queued_tasks": queued,
        "active_tasks": running,
        "current": current,
        "check_queue": check_queue,
        "apply_queue": apply_queue,
        "recent_activity": activity,
    }


def _task_activity_row(task: AgentTask) -> dict[str, Any]:
    payload = task.payload_json or {}
    job = payload.get("job") if isinstance(payload.get("job"), dict) else {}
    title = (
        job.get("title")
        or payload.get("job_title")
        or (payload.get("prepared_payload_json") or {}).get("job_title")
        or "Task"
    )
    company = job.get("company") or payload.get("company_name") or ""
    url = job.get("canonical_url") or payload.get("canonical_url") or ""
    result = task.result_json or {}
    verb = {
        "verify_posting": "Checking if posting is still active",
        "assist_apply": "Assisting apply (fill form, pause before submit)",
    }.get(task.task_type, task.task_type)
    filled = result.get("filled") or []
    if not isinstance(filled, list):
        filled = []
    really_filled = len(filled) > 0
    if task.status == "running" and task.task_type == "assist_apply":
        status_label = "Opening apply form & filling…"
    elif task.status == "awaiting_approval" and really_filled:
        status_label = "Ready for you — click Submit in the browser"
    elif task.status == "awaiting_approval" and not really_filled:
        status_label = "Not filled — open listing & click Apply"
    elif task.status == "needs_user":
        status_label = (
            "Not filled — needs you (Apply / login)"
            if task.task_type == "assist_apply" and not really_filled
            else "Needs you (login/CAPTCHA)"
        )
    else:
        status_label = {
            "queued": "Queued",
            "claimed": "Claimed by worker",
            "running": "Running in browser",
            "done": "Done",
            "failed": "Failed",
        }.get(task.status, task.status)
    detail = result.get("message") or result.get("reason") or task.last_error or ""
    # Don't keep a stale "Paused before submit" message when we never filled
    if task.status == "needs_user" and "Paused before submit" in str(detail):
        detail = result.get("message") or "Open listing, click Apply, then re-queue assist."
    if task.task_type == "verify_posting" and "active" in result:
        detail = f"{'Active' if result.get('active') else 'Expired/inactive'} — {result.get('reason') or ''}"
    job_blob = payload.get("job") if isinstance(payload.get("job"), dict) else {}
    open_form = (
        result.get("open_form_url")
        or result.get("final_url")
        or job_blob.get("canonical_url")
        or url
        or payload.get("canonical_url")
        or ""
    )
    return {
        "id": str(task.id),
        "task_type": task.task_type,
        "status": task.status,
        "status_label": status_label,
        "action": verb,
        "title": title,
        "company": company,
        "url": url,
        "open_form_url": open_form,
        "filled": filled,
        "application_id": str(task.application_id),
        "worker_id": task.worker_id,
        "detail": detail,
        "result": result,
        "updated_at": task.updated_at.isoformat() if task.updated_at else None,
        "created_at": task.created_at.isoformat() if task.created_at else None,
    }


def create_verify_tasks(db: Session, limit: int = 40) -> list[AgentTask]:
    """Queue verify tasks for unverified India-eligible jobs only (auto after crawl)."""
    from app.utils.india_locations import is_india_eligible_job

    profile = get_or_create_profile(db)
    verified = Job.qc_json.contains({"listing_verified": True})
    from sqlalchemy.orm import load_only

    from app.utils.experience_gate import is_junior_experience_job

    candidates = (
        db.query(Job)
        .options(
            load_only(
                Job.id,
                Job.canonical_url,
                Job.job_title,
                Job.company_name,
                Job.location,
                Job.work_mode,
                Job.experience_min,
                Job.experience_max,
                Job.match_score,
                Job.last_seen_at,
                Job.status,
                Job.qc_json,
                Job.user_state,
            )
        )
        .filter(Job.status == "active")
        .filter(Job.user_state.notin_(["applied", "dismissed"]))
        .filter(~Job.canonical_url.ilike("%example.com%"))
        .filter(~verified)
        .order_by(Job.match_score.desc().nullslast(), Job.last_seen_at.desc())
        .limit(max(limit * 8, 80))
        .all()
    )

    # Location/title/exp only — JDs were already gated at crawl ingest.
    jobs = [
        j
        for j in candidates
        if is_india_eligible_job(j.location or "", "", j.work_mode or "")
        and is_junior_experience_job(
            j.job_title or "",
            "",
            j.experience_min,
            j.experience_max,
        )
    ][:limit]
    recent = (
        db.query(AgentTask)
        .filter(
            AgentTask.task_type == "verify_posting",
            AgentTask.status.in_(["queued", "claimed", "running"]),
        )
        .all()
    )
    pending_ids = {(t.payload_json or {}).get("job_id") for t in recent}
    created: list[AgentTask] = []
    for job in jobs:
        if str(job.id) in pending_ids:
            continue
        app_id = _ensure_shell_application(db, profile.id, job)
        task = AgentTask(
            application_id=app_id,
            candidate_profile_id=profile.id,
            task_type="verify_posting",
            status="queued",
            payload_json={
                "job_id": str(job.id),
                "canonical_url": job.canonical_url,
                "job_title": job.job_title,
                "company_name": job.company_name,
            },
        )
        db.add(task)
        created.append(task)
    db.commit()
    for t in created:
        db.refresh(t)
    return created


def _ensure_shell_application(db: Session, profile_id, job: Job):
    app = (
        db.query(Application)
        .filter(Application.job_id == job.id, Application.candidate_profile_id == profile_id)
        .first()
    )
    if app:
        return app.id
    app = Application(
        job_id=job.id,
        candidate_profile_id=profile_id,
        status="DISCOVERED",
        prepared_payload_json={
            "job_title": job.job_title,
            "company_name": job.company_name,
            "canonical_url": job.canonical_url,
            "message": "Created for posting verification.",
        },
    )
    db.add(app)
    db.flush()
    return app.id


def apply_verify_result(db: Session, task_id: UUID, result: dict[str, Any]) -> AgentTask:
    from app.utils.experience_gate import is_junior_experience_job
    from app.utils.india_locations import is_india_eligible_job
    from app.services.application_service import prepare_application

    task = update_task(db, task_id, status="done", result=result)
    job_id = (task.payload_json or {}).get("job_id")
    if not job_id:
        return task
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        return task
    interpreted = interpret_playwright_result(result)
    india_ok = is_india_eligible_job(
        job.location or "", job.description_text or "", job.work_mode or ""
    )
    junior_ok = is_junior_experience_job(
        job.job_title or "",
        job.description_text or "",
        job.experience_min,
        job.experience_max,
    )
    job.qc_json = {
        **(job.qc_json or {}),
        "playwright_check": interpreted,
        "listing_verified": bool(interpreted.get("active")),
        "listing_verified_at": datetime.now(timezone.utc).isoformat(),
        "india_eligible": bool(interpreted.get("active") and india_ok),
        "junior_0_2": junior_ok,
    }
    if interpreted.get("active") and india_ok and not junior_ok:
        job.status = "expired"
        prior_issues = list((job.qc_json or {}).get("issues") or [])
        if "experience_above_0_2" not in prior_issues:
            prior_issues.append("experience_above_0_2")
        job.qc_json = {**(job.qc_json or {}), "issues": prior_issues}
        db.commit()
        db.refresh(task)
        return task
    if interpreted.get("active") and india_ok and junior_ok:
        if job.status == "expired":
            job.status = "active"
        job.portal_status = job.portal_status or "pending_review"
        db.commit()
        # Appear in Jobs / Applications — do NOT auto-queue browser assist.
        # Chrome was opening randomly whenever verify finished; user queues fill explicitly.
        try:
            prepare_application(db, job.id, notes="Ready after India verify — queue Assist when you want")
        except Exception:  # noqa: BLE001
            pass
        db.refresh(task)
        return task
    if interpreted.get("active") and not india_ok:
        # Verified but outside India feed — do not auto-apply
        job.qc_json = {**(job.qc_json or {}), "listing_verified": True, "india_eligible": False}
        db.commit()
        return task
    job.status = "expired"
    job.portal_status = "expired"
    db.commit()
    return task
