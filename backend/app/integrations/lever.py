from __future__ import annotations

from typing import Any, Iterable

import httpx

from app.core.config import get_settings
from app.core.rate_limit import pacer
from app.integrations.base import JobSourceAdapter

DEFAULT_COMPANIES = [
    "netflix",
    "shopify",
    "reddit",
    "twitch",
    "eventbrite",
    "box",
    "palantir",
]


class LeverAdapter(JobSourceAdapter):
    """Public postings API: https://api.lever.co/v0/postings/{company}"""

    source_name = "lever"
    display_name = "Lever"
    status = "Available"

    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        settings = get_settings()
        # Employer-board crawls fetch one board per call and pass a short per-board gap.
        gap = search_criteria.get("gap_seconds")
        if gap is None:
            await pacer.wait(self.source_name, settings.source_request_gap_seconds)
        query = (search_criteria.get("query") or "").strip().lower()
        limit = int(search_criteria.get("limit") or 40)
        companies = search_criteria.get("companies") or DEFAULT_COMPANIES

        jobs: list[dict] = []
        async with httpx.AsyncClient(timeout=40.0) as client:
            for company in companies:
                if len(jobs) >= limit:
                    break
                await pacer.wait(
                    self.source_name,
                    gap if gap is not None else max(2.0, settings.source_request_gap_seconds / 2),
                )
                url = f"https://api.lever.co/v0/postings/{company}"
                try:
                    response = await client.get(url, params={"mode": "json"})
                    if response.status_code >= 400:
                        continue
                    payload = response.json()
                except Exception:  # noqa: BLE001
                    continue

                for item in payload if isinstance(payload, list) else []:
                    title = item.get("text") or ""
                    categories = item.get("categories") or {}
                    loc = categories.get("location") or ""
                    desc = item.get("descriptionPlain") or item.get("description") or ""
                    blob = f"{title} {desc} {loc}".lower()
                    tokens = [t for t in query.replace("|", " ").split() if len(t) > 2]
                    if tokens and not any(t in blob for t in tokens):
                        continue
                    jobs.append(
                        {
                            "source_name": self.source_name,
                            "source_job_id": item.get("id"),
                            "canonical_url": item.get("hostedUrl") or item.get("applyUrl") or "",
                            "company_name": company.title(),
                            "job_title": title,
                            "location": loc or "Unknown",
                            "work_mode": "remote"
                            if "remote" in (loc or "").lower()
                            else "unknown",
                            "employment_type": (categories.get("commitment") or "unknown")
                            .lower()
                            .replace(" ", "_"),
                            "description_text": desc,
                            "posted_at": None,
                            "source_metadata": {"company": company, "categories": categories},
                        }
                    )
                    if len(jobs) >= limit:
                        break
        return jobs
