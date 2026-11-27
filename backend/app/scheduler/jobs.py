"""Scheduled multi-source discovery with polite pacing."""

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
        "sources": settings.scheduler_sources,
        "application_mode": settings.application_mode,
        "running": scheduler.running,
        "jobs": jobs,
        "last_run": _last_run,
    }


def _run_continuous_discovery() -> None:
    settings = get_settings()
    _last_run["status"] = "running"
    _last_run["detail"] = f"Multi-source discovery: {settings.scheduler_sources}"
    db = SessionLocal()
    try:
        result = asyncio.run(
            job_service.discover_all(
                db,
                {
                    "query": settings.scheduler_default_query,
                    "limit": settings.scheduler_search_limit,
                    "sources": settings.scheduler_sources,
                },
            )
        )
        _last_run["status"] = "ok"
        _last_run["detail"] = (
            f"created={result['created']} updated={result['updated']} "
            f"sources={result.get('per_source')} errors={result.get('errors')}"
        )
        logger.info("Continuous discovery finished: %s", _last_run["detail"])
    except Exception as exc:  # noqa: BLE001
        _last_run["status"] = "error"
        _last_run["detail"] = str(exc)
        logger.exception("Continuous discovery failed")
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
        _run_continuous_discovery,
        trigger=IntervalTrigger(minutes=minutes),
        id="continuous_discovery",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    scheduler.start()
    logger.info(
        "Scheduler started: multi-source every %s minutes (%s)",
        minutes,
        settings.scheduler_sources,
    )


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
        "continuous_discovery",
        trigger=IntervalTrigger(minutes=minutes),
    )
