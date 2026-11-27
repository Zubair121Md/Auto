from __future__ import annotations

from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class EmployerBoardOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    company_name: str
    ats_type: str
    board_token: str
    career_url: Optional[str] = None
    region_hint: str
    enabled: bool
    last_crawled_at: Optional[datetime] = None
    last_status: str
    last_error: str = ""
    jobs_found_last_run: int = 0
    crawl_priority: int = 100


class EmployerCrawlRequest(BaseModel):
    batch_size: int = Field(default=100, ge=1, le=500)
    query: str = "analyst OR python OR developer OR business"
    region: str = ""
    ats_type: str = ""
    # Keep crawling back-to-back until max_boards or boards run dry
    continuous: bool = False
    max_boards: int = Field(default=500, ge=1, le=2000)


class PortalDecisionRequest(BaseModel):
    reason: str = ""
