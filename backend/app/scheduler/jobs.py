"""Scheduled permitted job searches with polite pacing."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.interval import IntervalTrigger

from app.core.config import get_settings
from app.database.session import SessionLocal
from app.services import job_service

logger = logging.getLogger(__name__)

scheduler = BackgroundScheduler()
_last_run: dict[str, str] = {
    "status": "idle",
    "finished_at": "",
    "detail": "",
}


def get_scheduler_status() -> dict:
    settings = get_settings()
    jobs = []
    if scheduler.running:
        for job in scheduler.get_jobs():
            jobs.append(
                {
                    "id": job.id,
                    "next_run_time": job.next_run_time.isoformat()
                    if job.next_run_time
                    else None,
                }
            )
    return {
        "enabled": settings.scheduler_enabled,
        "interval_minutes": settings.scheduler_interval_minutes,
        "request_gap_seconds": settings.source_request_gap_seconds,
        "running": scheduler.running,
        "jobs": jobs,
        "last_run": _last_run,
    }


def _run_scheduled_remotive_search() -> None:
    settings = get_settings()
    _last_run["status"] = "running"
    _last_run["detail"] = "Remotive scheduled search started"
    db = SessionLocal()
    try:
        result = asyncio.run(
            job_service.search_jobs(
                db,
                {
                    "source": "remotive",
                    "query": settings.scheduler_default_query,
                    "limit": settings.scheduler_search_limit,
                },
            )
        )
        _last_run["status"] = "ok"
        _last_run["detail"] = (
            f"created={result['created']} updated={result['updated']}"
        )
        logger.info("Scheduled Remotive search finished: %s", _last_run["detail"])
    except Exception as exc:  # noqa: BLE001
        _last_run["status"] = "error"
        _last_run["detail"] = str(exc)
        logger.exception("Scheduled Remotive search failed")
    finally:
        _last_run["finished_at"] = datetime.now(timezone.utc).isoformat()
        db.close()


def start_scheduler() -> None:
    settings = get_settings()
    if not settings.scheduler_enabled:
        logger.info("Scheduler disabled")
        return
    if scheduler.running:
        return

    minutes = max(15, int(settings.scheduler_interval_minutes))
    scheduler.add_job(
        _run_scheduled_remotive_search,
        trigger=IntervalTrigger(minutes=minutes),
        id="remotive_search",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    scheduler.start()
    logger.info("Scheduler started: Remotive every %s minutes", minutes)


def stop_scheduler() -> None:
    if scheduler.running:
        scheduler.shutdown(wait=False)


def reschedule(interval_minutes: int) -> None:
    settings = get_settings()
    minutes = max(15, int(interval_minutes))
    if not scheduler.running:
        if settings.scheduler_enabled:
            start_scheduler()
        return
    scheduler.reschedule_job(
        "remotive_search",
        trigger=IntervalTrigger(minutes=minutes),
    )
