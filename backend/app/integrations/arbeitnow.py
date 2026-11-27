from __future__ import annotations

from typing import Any, Iterable

import httpx

from app.core.config import get_settings
from app.core.rate_limit import pacer
from app.integrations.base import JobSourceAdapter


class ArbeitnowAdapter(JobSourceAdapter):
    """Public API: https://www.arbeitnow.com/api/job-board-api"""

    source_name = "arbeitnow"
    display_name = "Arbeitnow"
    status = "Available"
    base_url = "https://www.arbeitnow.com/api/job-board-api"

    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        settings = get_settings()
        await pacer.wait(self.source_name, settings.source_request_gap_seconds)
        query = (search_criteria.get("query") or "").strip().lower()
        limit = int(search_criteria.get("limit") or 25)

        async with httpx.AsyncClient(timeout=45.0) as client:
            response = await client.get(self.base_url)
            response.raise_for_status()
            payload = response.json()

        jobs = []
        for item in payload.get("data") or []:
            title = item.get("title") or ""
            tags = " ".join(item.get("tags") or [])
            blob = f"{title} {tags} {item.get('description') or ''}".lower()
            if query and query not in blob:
                continue
            jobs.append(
                {
                    "source_name": self.source_name,
                    "source_job_id": item.get("slug") or item.get("url"),
                    "canonical_url": item.get("url") or "",
                    "company_name": item.get("company_name") or "",
                    "job_title": title,
                    "location": item.get("location") or "Remote",
                    "work_mode": "remote" if item.get("remote") else "unknown",
                    "description_text": item.get("description") or "",
                    "posted_at": item.get("created_at"),
                    "source_metadata": {"tags": item.get("tags") or []},
                }
            )
            if len(jobs) >= limit:
                break
        return jobs
