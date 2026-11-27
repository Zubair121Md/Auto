from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.session import get_db

router = APIRouter(tags=["health"])


@router.get("/health")
def health(db: Session = Depends(get_db)) -> dict:
    settings = get_settings()
    db_ok = False
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    return {
        "status": "ok" if db_ok else "degraded",
        "app_env": settings.app_env,
        "database": "connected" if db_ok else "unavailable",
        "ai_provider": settings.ai_provider,
        "require_user_approval_before_submit": (
            settings.require_user_approval_before_submit
        ),
    }
