from __future__ import annotations

from typing import Any, Iterable

import httpx

from app.core.config import get_settings
from app.core.rate_limit import pacer
from app.integrations.base import JobSourceAdapter


class AdzunaAdapter(JobSourceAdapter):
    """Official API — requires ADZUNA_APP_ID + ADZUNA_APP_KEY."""

    source_name = "adzuna"
    display_name = "Adzuna"
    status = "Requires configuration"

    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        settings = get_settings()
        if not settings.adzuna_app_id or not settings.adzuna_app_key:
            return []

        await pacer.wait(self.source_name, settings.source_request_gap_seconds)
        country = (search_criteria.get("country") or settings.adzuna_country or "in").lower()
        query = (search_criteria.get("query") or settings.scheduler_default_query).strip()
        limit = int(search_criteria.get("limit") or 25)
        url = f"https://api.adzuna.com/v1/api/jobs/{country}/search/1"
        params = {
            "app_id": settings.adzuna_app_id,
            "app_key": settings.adzuna_app_key,
            "results_per_page": min(limit, 50),
            "what": query,
            "content-type": "application/json",
        }

        async with httpx.AsyncClient(timeout=40.0) as client:
            response = await client.get(url, params=params)
            response.raise_for_status()
            payload = response.json()

        jobs = []
        for item in payload.get("results") or []:
            salary_min = item.get("salary_min")
            salary_max = item.get("salary_max")
            # Adzuna often yearly absolute currency — leave as salary_*, LPA parser may still help from description
            jobs.append(
                {
                    "source_name": self.source_name,
                    "source_job_id": str(item.get("id")),
                    "canonical_url": item.get("redirect_url") or "",
                    "company_name": (item.get("company") or {}).get("display_name") or "",
                    "job_title": item.get("title") or "",
                    "location": (item.get("location") or {}).get("display_name") or "",
                    "description_text": item.get("description") or "",
                    "salary_min": salary_min,
                    "salary_max": salary_max,
                    "salary_currency": "INR" if country == "in" else None,
                    "posted_at": item.get("created"),
                    "source_metadata": {"category": item.get("category")},
                }
            )
        return jobs
