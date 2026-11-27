import uuid
from datetime import datetime
from typing import Any, Optional

from sqlalchemy import Boolean, DateTime, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base


class EmployerBoard(Base):
    """Curated employer career page / ATS board for automated discovery."""

    __tablename__ = "employer_boards"
    __table_args__ = (
        UniqueConstraint("ats_type", "board_token", name="uq_employer_ats_token"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    company_name: Mapped[str] = mapped_column(String(255), nullable=False)
    ats_type: Mapped[str] = mapped_column(
        String(40), nullable=False, index=True
    )  # greenhouse | lever | ashby | rss | career_xml
    board_token: Mapped[str] = mapped_column(String(500), nullable=False)
    career_url: Mapped[Optional[str]] = mapped_column(String(1000), nullable=True)
    region_hint: Mapped[str] = mapped_column(String(80), nullable=False, default="global")
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    last_crawled_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_status: Mapped[str] = mapped_column(
        String(40), nullable=False, default="pending"
    )  # pending | ok | empty | error | disabled
    last_error: Mapped[str] = mapped_column(Text, nullable=False, default="")
    jobs_found_last_run: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    crawl_priority: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
