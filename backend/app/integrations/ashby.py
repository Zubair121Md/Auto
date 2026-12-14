from __future__ import annotations

from typing import Any, Iterable

import httpx

from app.core.config import get_settings
from app.core.rate_limit import pacer
from app.integrations.base import JobSourceAdapter


class AshbyAdapter(JobSourceAdapter):
    """Public Ashby job board API: https://api.ashbyhq.com/posting-api/job-board/{board}"""

    source_name = "ashby"
    display_name = "Ashby"
    status = "Available"

    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        settings = get_settings()
        # Employer-board crawls fetch one board per call and pass a short per-board gap.
        gap = search_criteria.get("gap_seconds")
        if gap is None:
            await pacer.wait(self.source_name, settings.source_request_gap_seconds)
        query = (search_criteria.get("query") or "").strip().lower()
        limit = int(search_criteria.get("limit") or 40)
        boards = search_criteria.get("boards") or search_criteria.get("companies") or []
        if isinstance(boards, str):
            boards = [b.strip() for b in boards.split(",") if b.strip()]

        jobs: list[dict] = []
        async with httpx.AsyncClient(timeout=40.0) as client:
            for board in boards:
                if len(jobs) >= limit:
                    break
                await pacer.wait(
                    self.source_name,
                    gap if gap is not None else max(2.0, settings.source_request_gap_seconds / 2),
                )
                url = f"https://api.ashbyhq.com/posting-api/job-board/{board}"
                try:
                    response = await client.get(url, params={"includeCompensation": "true"})
                    if response.status_code >= 400:
                        continue
                    payload = response.json()
                except Exception:  # noqa: BLE001
                    continue

                for item in payload.get("jobs") or []:
                    title = item.get("title") or ""
                    loc = ""
                    if isinstance(item.get("location"), str):
                        loc = item["location"]
                    elif isinstance(item.get("location"), dict):
                        loc = item["location"].get("name") or ""
                    desc = item.get("descriptionPlain") or item.get("descriptionHtml") or ""
                    blob = f"{title} {desc} {loc}".lower()
                    tokens = [
                        t
                        for t in query.replace(" OR ", " ").replace("|", " ").split()
                        if len(t) > 2
                    ]
                    if tokens and not any(t in blob for t in tokens):
                        continue
                    jobs.append(
                        {
                            "source_name": self.source_name,
                            "source_job_id": str(item.get("id") or item.get("jobUrl") or title),
                            "canonical_url": item.get("jobUrl") or item.get("applyUrl") or "",
                            "company_name": board.replace("-", " ").title(),
                            "job_title": title,
                            "location": loc or "Unknown",
                            "description_text": desc,
                            "posted_at": item.get("publishedAt"),
                            "source_metadata": {"board": board, "department": item.get("department")},
                        }
                    )
                    if len(jobs) >= limit:
                        break
        return jobs
