from __future__ import annotations

import re
from typing import Any, Iterable

import httpx

from app.core.config import get_settings
from app.core.rate_limit import pacer
from app.integrations.base import JobSourceAdapter

# Public board tokens (Greenhouse Job Board API)
DEFAULT_BOARDS = [
    "stripe",
    "airbnb",
    "discord",
    "figma",
    "notion",
    "cloudflare",
    "datadog",
    "gitlab",
    "hashicorp",
    "twilio",
]


class GreenhouseAdapter(JobSourceAdapter):
    """Public boards API: https://boards-api.greenhouse.io/v1/boards/{token}/jobs"""

    source_name = "greenhouse"
    display_name = "Greenhouse"
    status = "Available"

    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        settings = get_settings()
        # Employer-board crawls fetch one board per call and pass a short per-board gap.
        gap = search_criteria.get("gap_seconds")
        if gap is None:
            await pacer.wait(self.source_name, settings.source_request_gap_seconds)
        query = (search_criteria.get("query") or "").strip().lower()
        limit = int(search_criteria.get("limit") or 40)
        boards = search_criteria.get("boards") or DEFAULT_BOARDS

        jobs: list[dict] = []
        async with httpx.AsyncClient(timeout=40.0) as client:
            for board in boards:
                if len(jobs) >= limit:
                    break
                await pacer.wait(
                    self.source_name,
                    gap if gap is not None else max(2.0, settings.source_request_gap_seconds / 2),
                )
                url = f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs"
                try:
                    response = await client.get(url, params={"content": "true"})
                    if response.status_code >= 400:
                        continue
                    payload = response.json()
                except Exception:  # noqa: BLE001
                    continue

                for item in payload.get("jobs") or []:
                    title = item.get("title") or ""
                    loc = ""
                    if item.get("location") and isinstance(item["location"], dict):
                        loc = item["location"].get("name") or ""
                    desc = item.get("content") or ""
                    # Strip HTML for matching; keep raw for normalize to clean
                    plain = re.sub(r"<[^>]+>", " ", desc).lower()
                    blob = f"{title} {plain}".lower()
                    if query:
                        tokens = [
                            t
                            for t in re.split(r"\s+|\|", query.replace(" OR ", " ").replace(" or ", " "))
                            if len(t) > 2
                        ]
                        if tokens and not any(t in blob for t in tokens):
                            continue
                    from app.utils.greenhouse_urls import prefer_greenhouse_job_url

                    abs_url = (item.get("absolute_url") or "").strip()
                    if abs_url and not abs_url.startswith(("http://", "https://")):
                        abs_url = f"https://boards.greenhouse.io{abs_url if abs_url.startswith('/') else '/' + abs_url}"
                    # Always store boards.greenhouse.io/…/jobs/{id} — marketing ?gh_jid= pages break Open listing
                    job_id = item.get("id")
                    abs_url = prefer_greenhouse_job_url(
                        absolute_url=abs_url, board=str(board), job_id=job_id
                    )
                    jobs.append(
                        {
                            "source_name": self.source_name,
                            "source_job_id": str(job_id),
                            "canonical_url": abs_url,
                            "company_name": board.title(),
                            "job_title": title,
                            "location": loc or "Unknown",
                            "description_text": desc,
                            "posted_at": item.get("first_published") or item.get("updated_at"),
                            "source_metadata": {
                                "board": board,
                                "departments": item.get("departments"),
                                "absolute_url_raw": item.get("absolute_url"),
                            },
                        }
                    )
                    if len(jobs) >= limit:
                        break
        return jobs
