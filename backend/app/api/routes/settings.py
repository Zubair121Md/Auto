from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.scheduler.jobs import get_scheduler_status, reschedule

router = APIRouter(prefix="/api/v1", tags=["settings"])


class SchedulerUpdate(BaseModel):
    interval_minutes: int = Field(ge=15, le=1440)


@router.get("/settings")
def get_app_settings() -> dict:
    settings = get_settings()
    return {
        "app_env": settings.app_env,
        "ai_provider": settings.ai_provider,
        "application_mode": settings.application_mode,
        "require_user_approval_before_submit": (
            settings.require_user_approval_before_submit
        ),
        "source_request_gap_seconds": settings.source_request_gap_seconds,
        "scheduler": get_scheduler_status(),
        "supabase_configured": bool(settings.supabase_url),
        "adzuna_configured": bool(settings.adzuna_app_id and settings.adzuna_app_key),
        "database_host_hint": _db_host_hint(settings.database_url),
        "policy": {
            "human_approval_required": settings.require_user_approval_before_submit
            or settings.application_mode != "automatic",
            "no_captcha_bypass": True,
            "no_bot_evasion": True,
            "no_linkedin_naukri_scrape": True,
            "polite_pacing_only": True,
            "continuous_sources": settings.scheduler_sources,
        },
    }


@router.put("/settings/scheduler")
def update_scheduler(payload: SchedulerUpdate) -> dict:
    # Runtime reschedule; persist via env/restart for durable change in deploy
    reschedule(payload.interval_minutes)
    status = get_scheduler_status()
    status["interval_minutes"] = payload.interval_minutes
    status["note"] = (
        "Interval applied for this process. Set SCHEDULER_INTERVAL_MINUTES in "
        ".env / host secrets for persistence across restarts."
    )
    return status


def _db_host_hint(url: str) -> str:
    try:
        # postgresql+psycopg://user:pass@host:port/db
        after_at = url.split("@", 1)[1]
        host = after_at.split("/", 1)[0]
        return host
    except Exception:  # noqa: BLE001
        return "unknown"
