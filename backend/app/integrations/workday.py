"""Workday career sites via the public CXS JSON API (board token: ``tenant|wdN|site``)."""

from __future__ import annotations

import asyncio
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Optional

import httpx

from app.integrations.base import JobSourceAdapter

CITY_QUERIES = ["Hyderabad", "Bangalore", "Bengaluru"]
CITY_RE = re.compile(r"hyderabad|bangalore|bengaluru|telangana|karnataka", re.I)
SENIOR_TITLE = re.compile(
    r"\b(senior|sr\.?|lead|principal|staff|director|architect|manager|head|vp|"
    r"vice\s+president|chief|distinguished|fellow|lmts|pmts|smts|sme|experts?|III|IV|V)\b",
    re.I,
)
PAGE_SIZE = 20
MAX_PAGES_PER_QUERY = 15
DETAIL_CAP = 40
MAX_AGE_DAYS = 30
REQUEST_GAP = 1.2

# Workday tenants share infrastructure and 429 under parallel load: one request at a time.
_lock = asyncio.Lock()
# Workday's edge returns 429 to non-browser user agents.
HEADERS = {
    "Accept": "application/json",
    "Accept-Language": "en-US,en;q=0.9",
    "Content-Type": "application/json",
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
    ),
}


def parse_token(token: str) -> tuple[str, str, str]:
    tenant, wd, site = token.split("|", 2)
    return tenant, wd, site


def posted_days(text: str) -> int:
    t = (text or "").lower()
    if "today" in t:
        return 0
    if "yesterday" in t:
        return 1
    m = re.search(r"(\d+)\+?\s*days?", t)
    return int(m.group(1)) if m else 999


def clean_location(loc: str) -> str:
    parts = [p.strip() for p in re.split(r",", loc or "") if p.strip()]
    out: list[str] = []
    for p in parts:
        if p.lower() not in {x.lower() for x in out}:
            out.append(p)
    if not any("india" in p.lower() for p in out):
        out.append("India")
    return ", ".join(out)


def _strip_html(html: str) -> str:
    text = re.sub(r"<(br|/p|/li|/div)[^>]*>", "\n", html or "", flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"&nbsp;|&#xa0;", " ", text)
    text = re.sub(r"&amp;", "&", text)
    return re.sub(r"[ \t]+", " ", text).strip()


class Throttled(Exception):
    pass


async def _request(client: httpx.AsyncClient, method: str, url: str, **kw) -> Optional[dict]:
    """JSON body, None on 4xx/5xx; raises Throttled when 429 persists."""
    for attempt in range(3):
        async with _lock:
            try:
                r = await client.request(method, url, **kw)
            except Exception:  # noqa: BLE001
                r = None
            await asyncio.sleep(REQUEST_GAP)
        if r is None:
            continue
        if r.status_code == 429:
            await asyncio.sleep(5 * (attempt + 1))
            continue
        if r.status_code >= 400:
            return None
        try:
            return r.json()
        except ValueError:
            return None
    raise Throttled(url)


class WorkdayAdapter(JobSourceAdapter):
    source_name = "workday"
    display_name = "Workday"
    status = "Available"

    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        boards = search_criteria.get("boards") or []
        skip_detail = set(search_criteria.get("skip_detail_ids") or [])
        company = search_criteria.get("company_name") or ""
        jobs: list[dict] = []
        async with httpx.AsyncClient(
            timeout=30.0, headers=HEADERS
        ) as client:
            for token in boards:
                jobs.extend(await self._board(client, token, company, skip_detail))
        return jobs

    async def _board(
        self, client: httpx.AsyncClient, token: str, company: str, skip_detail: set[str]
    ) -> list[dict]:
        tenant, wd, site = parse_token(token)
        host = f"https://{tenant}.{wd}.myworkdayjobs.com"
        api = f"{host}/wday/cxs/{tenant}/{site}"

        listings: dict[str, dict] = {}
        for city in CITY_QUERIES:
            for page in range(MAX_PAGES_PER_QUERY):
                data = await _request(
                    client,
                    "POST",
                    f"{api}/jobs",
                    json={"appliedFacets": {}, "limit": PAGE_SIZE, "offset": page * PAGE_SIZE, "searchText": city},
                )
                postings = (data or {}).get("jobPostings") or []
                for p in postings:
                    path = p.get("externalPath")
                    loc = p.get("locationsText") or ""
                    # Multi-location postings show "N Locations"; the detail call confirms the city.
                    if path and (CITY_RE.search(loc) or "location" in loc.lower()):
                        listings.setdefault(path, p)
                if len(postings) < PAGE_SIZE:
                    break

        records: list[dict] = []
        to_detail: list[tuple[int, str, dict]] = []
        for path, p in listings.items():
            job_id = f"{tenant}:{path}"
            title = p.get("title") or ""
            age = posted_days(p.get("postedOn") or "")
            base = {
                "source_name": self.source_name,
                "source_job_id": job_id,
                "canonical_url": f"{host}/en-US/{site}{path}",
                "company_name": company or tenant.title(),
                "job_title": title,
                "location": p.get("locationsText") or "",
                "description_text": "",
                "posted_at": None,
                "source_metadata": {"workday": token, "posted_on": p.get("postedOn")},
                "_listing_only": True,
            }
            records.append(base)
            if job_id in skip_detail or SENIOR_TITLE.search(title) or age > MAX_AGE_DAYS:
                continue
            to_detail.append((age, path, base))

        to_detail.sort(key=lambda x: x[0])
        for _, path, base in to_detail[:DETAIL_CAP]:
            try:
                data = await _request(client, "GET", f"{api}{path}")
            except Throttled:
                break
            info = (data or {}).get("jobPostingInfo") or {}
            if not info:
                continue
            locs = [info.get("location") or ""] + list(info.get("additionalLocations") or [])
            city_locs = [l for l in locs if CITY_RE.search(l)]
            base["_detailed"] = True
            if not city_locs:
                continue
            age = posted_days(base["source_metadata"]["posted_on"] or "")
            posted = info.get("startDate") or (
                datetime.now(timezone.utc) - timedelta(days=age)
            ).isoformat()
            base.update(
                {
                    "location": clean_location(", ".join(city_locs)),
                    "description_text": _strip_html(info.get("jobDescription") or ""),
                    "canonical_url": info.get("externalUrl") or base["canonical_url"],
                    "employment_type": (info.get("timeType") or "unknown").lower().replace(" ", "_"),
                    "posted_at": posted,
                    "_listing_only": False,
                }
            )
        return records
