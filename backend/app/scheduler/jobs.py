"""Scheduled multi-source discovery with polite pacing."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.interval import IntervalTrigger

from app.core.config import get_settings
from app.database.session import SessionLocal
from app.services import employer_discovery, job_service

logger = logging.getLogger(__name__)

scheduler = BackgroundScheduler()
_last_run: dict[str, str] = {
    "status": "idle",
    "finished_at": "",
    "detail": "",
}
_last_employer_run: dict[str, str] = {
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
        "last_employer_run": _last_employer_run,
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


def _run_employer_crawl() -> None:
    settings = get_settings()
    _last_employer_run["status"] = "running"
    _last_employer_run["detail"] = "Employer board batch crawl"
    db = SessionLocal()
    try:
        result = asyncio.run(
            employer_discovery.crawl_employer_continuous(
                db,
                batch_size=100,
                max_boards=500,
                query=settings.scheduler_default_query,
            )
        )
        # Employer crawl already queues India verifies; keep a top-up pass
        try:
            from app.services import agent_service

            agent_service.create_verify_tasks(db, limit=30)
        except Exception:  # noqa: BLE001
            pass
        _last_employer_run["status"] = "ok"
        _last_employer_run["detail"] = (
            f"boards={result['boards_crawled']} created={result['created']} "
            f"updated={result['updated']} errors={len(result.get('errors') or [])}"
        )
        logger.info("Employer crawl finished: %s", _last_employer_run["detail"])
    except Exception as exc:  # noqa: BLE001
        _last_employer_run["status"] = "error"
        _last_employer_run["detail"] = str(exc)
        logger.exception("Employer crawl failed")
    finally:
        _last_employer_run["finished_at"] = datetime.now(timezone.utc).isoformat()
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
    # Rotate ~25 employer boards each cycle (covers 500+ over ~a day at 60m)
    scheduler.add_job(
        _run_employer_crawl,
        trigger=IntervalTrigger(minutes=minutes),
        id="employer_board_crawl",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    scheduler.start()
    logger.info(
        "Scheduler started: multi-source + employer boards every %s minutes (%s)",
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
