"""SmartRecruiters public postings API (board token: company identifier)."""

from __future__ import annotations

import asyncio
from typing import Any, Iterable

import httpx

from app.integrations.base import JobSourceAdapter
from app.integrations.workday import CITY_RE, SENIOR_TITLE, _strip_html, clean_location

API = "https://api.smartrecruiters.com/v1/companies"
DETAIL_CAP = 40
REQUEST_GAP = 0.5
MAX_PAGES = 10


class SmartRecruitersAdapter(JobSourceAdapter):
    source_name = "smartrecruiters"
    display_name = "SmartRecruiters"
    status = "Available"

    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        boards = search_criteria.get("boards") or []
        skip_detail = set(search_criteria.get("skip_detail_ids") or [])
        company = search_criteria.get("company_name") or ""
        jobs: list[dict] = []
        async with httpx.AsyncClient(timeout=30.0) as client:
            for token in boards:
                jobs.extend(await self._board(client, token, company, skip_detail))
        return jobs

    async def _get(self, client: httpx.AsyncClient, url: str, **kw) -> dict | None:
        for attempt in range(3):
            try:
                r = await client.get(url, **kw)
            except Exception:  # noqa: BLE001
                r = None
            await asyncio.sleep(REQUEST_GAP)
            if r is None:
                continue
            if r.status_code == 429:
                await asyncio.sleep(5 * (attempt + 1))
                continue
            return r.json() if r.status_code < 400 else None
        return None

    async def _board(
        self, client: httpx.AsyncClient, token: str, company: str, skip_detail: set[str]
    ) -> list[dict]:
        postings: list[dict] = []
        for page in range(MAX_PAGES):
            data = await self._get(
                client,
                f"{API}/{token}/postings",
                params={"country": "in", "limit": 100, "offset": page * 100},
            )
            content = (data or {}).get("content") or []
            postings.extend(content)
            if len(content) < 100:
                break

        records: list[dict] = []
        to_detail: list[dict] = []
        for p in postings:
            loc = (p.get("location") or {}).get("fullLocation") or ""
            if not CITY_RE.search(loc):
                continue
            title = p.get("name") or ""
            rec = {
                "source_name": self.source_name,
                "source_job_id": str(p.get("id")),
                "canonical_url": f"https://jobs.smartrecruiters.com/{token}/{p.get('id')}",
                "company_name": company or (p.get("company") or {}).get("name") or token,
                "job_title": title,
                "location": clean_location(loc),
                "description_text": "",
                "employment_type": ((p.get("typeOfEmployment") or {}).get("label") or "unknown")
                .lower()
                .replace("-", "_")
                .replace(" ", "_"),
                "posted_at": p.get("releasedDate"),
                "source_metadata": {
                    "smartrecruiters": token,
                    "experience_level": (p.get("experienceLevel") or {}).get("id"),
                },
                "_listing_only": True,
            }
            records.append(rec)
            level = (p.get("experienceLevel") or {}).get("id") or ""
            if (
                rec["source_job_id"] in skip_detail
                or SENIOR_TITLE.search(title)
                or level == "director"
            ):
                continue
            to_detail.append(rec)

        to_detail.sort(key=lambda r: r["posted_at"] or "", reverse=True)
        for rec in to_detail[:DETAIL_CAP]:
            d = await self._get(client, f"{API}/{token}/postings/{rec['source_job_id']}")
            if not d:
                continue
            rec["_detailed"] = True
            if d.get("active") is False:
                continue
            sections = (d.get("jobAd") or {}).get("sections") or {}
            text = "\n\n".join(
                _strip_html((sections.get(k) or {}).get("text") or "")
                for k in ("jobDescription", "qualifications", "additionalInformation")
            )
            rec.update(
                {
                    "description_text": text,
                    "canonical_url": d.get("postingUrl") or rec["canonical_url"],
                    "_listing_only": False,
                }
            )
        return records
