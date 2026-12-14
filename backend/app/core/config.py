from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.core.db_url import normalize_database_url

ROOT_DIR = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    app_host: str = "127.0.0.1"
    app_port: int = 8000
    app_cors_origins: str = (
        "http://localhost:5173,http://127.0.0.1:5173,"
        "https://auto-lovat-gamma.vercel.app"
    )

    # Local Postgres or Supabase connection string (Session mode / URI)
    database_url: str = (
        "postgresql+psycopg://applypilot:change-me@localhost:5432/applypilot"
    )

    # Optional Supabase extras (storage/auth later)
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    # Session pooler host (IPv4). Used to rewrite db.*.supabase.co on Render.
    supabase_pooler_host: str = "aws-1-ap-northeast-1.pooler.supabase.com"

    ai_provider: str = "none"
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = ""
    openai_api_key: str = ""
    openai_model: str = ""

    storage_dir: str = "./storage"
    max_upload_mb: int = 15
    log_level: str = "INFO"

    require_user_approval_before_submit: bool = True

    # semi_automatic = prepare + fill, pause for approval
    # automatic = may submit only on explicitly permitted integrations (still no CAPTCHA bypass)
    application_mode: str = "semi_automatic"

    # Polite pacing for permitted outbound APIs (seconds between calls per source)
    source_request_gap_seconds: float = 8.0

    # Continuous multi-source discovery — minimum 15 minutes
    scheduler_enabled: bool = True
    scheduler_interval_minutes: int = 60
    scheduler_default_query: str = "analyst OR business analyst OR data analyst OR python"
    scheduler_search_limit: int = 80
    scheduler_sources: str = "remotive,arbeitnow,greenhouse,lever,adzuna"
    # Prefer India-focused locations when scoring / filtering discovery
    preferred_market: str = "India"
    # Keep ~this many Open (verified, 0–2 YOE, Hyd/BLR) roles; refill after apply
    target_open_jobs: int = 150

    adzuna_app_id: str = ""
    adzuna_app_key: str = ""
    adzuna_country: str = "in"

    @field_validator("database_url", mode="before")
    @classmethod
    def _normalize_db(cls, value: str) -> str:
        return normalize_database_url(str(value))

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.app_cors_origins.split(",") if o.strip()]

    @property
    def storage_path(self) -> Path:
        path = Path(self.storage_dir)
        if not path.is_absolute():
            path = ROOT_DIR / path
        return path


@lru_cache
def get_settings() -> Settings:
    return Settings()
