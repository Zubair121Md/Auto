from __future__ import annotations

from typing import Any, Iterable

import httpx

from app.core.config import get_settings
from app.core.rate_limit import pacer
from app.integrations.base import JobSourceAdapter


class RemotiveAdapter(JobSourceAdapter):
    """Official public API: https://remotive.com/api/remote-jobs"""

    source_name = "remotive"
    display_name = "Remotive (public API)"
    status = "Available"
    base_url = "https://remotive.com/api/remote-jobs"

    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        settings = get_settings()
        # Respect rate limits — not for evading bot detection
        await pacer.wait(self.source_name, settings.source_request_gap_seconds)

        params: dict[str, str] = {}
        query = (search_criteria.get("query") or "").strip()
        category = (search_criteria.get("category") or "").strip()
        if query:
            params["search"] = query
        if category:
            params["category"] = category
        limit = int(search_criteria.get("limit") or 25)

        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.get(self.base_url, params=params)
            response.raise_for_status()
            payload = response.json()

        jobs = []
        for item in (payload.get("jobs") or [])[:limit]:
            tags = item.get("tags") or []
            candidate_desc = item.get("description") or ""
            jobs.append(
                {
                    "source_name": self.source_name,
                    "source_job_id": str(item.get("id")),
                    "canonical_url": item.get("url") or "",
                    "company_name": item.get("company_name") or "",
                    "job_title": item.get("title") or "",
                    "location": item.get("candidate_required_location") or "Remote",
                    "work_mode": "remote",
                    "employment_type": (item.get("job_type") or "unknown")
                    .lower()
                    .replace("-", "_")
                    .replace(" ", "_"),
                    "description_text": candidate_desc,
                    "salary_text": item.get("salary") or "",
                    "posted_at": item.get("publication_date"),
                    "source_metadata": {
                        "category": item.get("category"),
                        "tags": tags,
                    },
                }
            )
        return jobs
