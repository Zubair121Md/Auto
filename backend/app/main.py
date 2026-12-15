from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from app.api.routes import agent, applications, health, jobs, portal, profile, settings as settings_routes
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.scheduler.jobs import start_scheduler, stop_scheduler


@asynccontextmanager
async def lifespan(_: FastAPI):
    configure_logging()
    settings = get_settings()
    settings.storage_path.mkdir(parents=True, exist_ok=True)
    (settings.storage_path / "resumes").mkdir(exist_ok=True)
    (settings.storage_path / "generated_resumes").mkdir(exist_ok=True)
    (settings.storage_path / "cover_letters").mkdir(exist_ok=True)
    (settings.storage_path / "docs").mkdir(exist_ok=True)
    # Ensure shipped candidate knowledge base is available under storage/docs
    try:
        from pathlib import Path
        import shutil

        shipped = Path(__file__).resolve().parents[1] / "data" / "knowledge"
        dest = settings.storage_path / "docs"
        if shipped.exists():
            for md in shipped.glob("*.md"):
                target = dest / md.name
                if not target.exists() or md.stat().st_mtime > target.stat().st_mtime:
                    shutil.copy2(md, target)
    except Exception:  # noqa: BLE001
        pass
    start_scheduler()
    try:
        yield
    finally:
        stop_scheduler()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="ApplyPilot AI",
        description=(
            "Personal job-search workspace. Automates research and document "
            "preparation; requires human approval before any final submission."
        ),
        version="0.1.0",
        lifespan=lifespan,
    )
    # Always include known web origin; merge with APP_CORS_ORIGINS from env.
    # Also allow any *.vercel.app preview (regex) so deploys don't look like "CORS failures".
    origins = list(
        dict.fromkeys(
            [
                *settings.cors_origins,
                "https://auto-lovat-gamma.vercel.app",
                "http://localhost:5173",
                "http://127.0.0.1:5173",
            ]
        )
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_origin_regex=r"https://.*\.vercel\.app",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["*"],
    )

    @app.exception_handler(OperationalError)
    async def db_operational_error(_: Request, exc: OperationalError):
        # Always return JSON + let CORS middleware attach headers (avoids fake CORS errors)
        detail = str(exc.orig) if getattr(exc, "orig", None) else str(exc)
        return JSONResponse(
            status_code=503,
            content={
                "detail": "Database busy (connection pool). Retry in a few seconds.",
                "error": detail[:300],
            },
        )

    @app.get("/")
    def root() -> dict:
        return {
            "name": "ApplyPilot AI",
            "status": "ok",
            "health": "/health",
            "docs": "/docs",
            "api": "/api/v1",
        }

    app.include_router(health.router)
    app.include_router(profile.router)
    app.include_router(jobs.router)
    app.include_router(applications.router)
    app.include_router(agent.router)
    app.include_router(portal.router)
    app.include_router(settings_routes.router)
    return app


app = create_app()
