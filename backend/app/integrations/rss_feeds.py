from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from typing import Any, Iterable
from xml.etree.ElementTree import ParseError

import httpx

from app.core.config import get_settings
from app.core.rate_limit import pacer
from app.integrations.base import JobSourceAdapter


def _text(el: ET.Element | None) -> str:
    if el is None:
        return ""
    return "".join(el.itertext()).strip()


def _strip_html(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", text or "")).strip()


class RssFeedAdapter(JobSourceAdapter):
    """Parse RSS/Atom/XML job feeds from approved URLs."""

    source_name = "rss"
    display_name = "RSS / XML feeds"
    status = "Available"

    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        settings = get_settings()
        await pacer.wait(self.source_name, settings.source_request_gap_seconds)
        feeds = search_criteria.get("feeds") or search_criteria.get("boards") or []
        if isinstance(feeds, str):
            feeds = [f.strip() for f in feeds.split(",") if f.strip()]
        query = (search_criteria.get("query") or "").strip().lower()
        limit = int(search_criteria.get("limit") or 40)

        jobs: list[dict] = []
        async with httpx.AsyncClient(timeout=40.0, follow_redirects=True) as client:
            for feed_url in feeds:
                if len(jobs) >= limit:
                    break
                await pacer.wait(self.source_name, max(2.0, settings.source_request_gap_seconds / 2))
                try:
                    response = await client.get(feed_url)
                    if response.status_code >= 400:
                        continue
                    root = ET.fromstring(response.text)
                except (ParseError, Exception):  # noqa: BLE001
                    continue

                items = root.findall(".//item") or root.findall(
                    ".//{http://www.w3.org/2005/Atom}entry"
                )
                for item in items:
                    title = _text(item.find("title")) or _text(
                        item.find("{http://www.w3.org/2005/Atom}title")
                    )
                    link_el = item.find("link")
                    link = _text(link_el)
                    if not link:
                        atom_link = item.find("{http://www.w3.org/2005/Atom}link")
                        if atom_link is not None:
                            link = atom_link.attrib.get("href") or _text(atom_link)
                    desc = _strip_html(
                        _text(item.find("description"))
                        or _text(item.find("{http://www.w3.org/2005/Atom}summary"))
                        or _text(item.find("{http://www.w3.org/2005/Atom}content"))
                    )
                    blob = f"{title} {desc}".lower()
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
                            "source_job_id": link or title,
                            "canonical_url": link or feed_url,
                            "company_name": search_criteria.get("company_name")
                            or "Feed listing",
                            "job_title": title or "Untitled role",
                            "location": "Unknown",
                            "description_text": desc,
                            "posted_at": _text(item.find("pubDate"))
                            or _text(item.find("{http://www.w3.org/2005/Atom}updated")),
                            "source_metadata": {"feed": feed_url},
                        }
                    )
                    if len(jobs) >= limit:
                        break
        return jobs
