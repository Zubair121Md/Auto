"""Check whether a job posting URL is still active (HTTP first; Playwright via local agent)."""

from __future__ import annotations

import re
from typing import Any

import httpx

CLOSED_PATTERNS = [
    r"no longer available",
    r"job not found",
    r"position has been filled",
    r"this job is closed",
    r"posting has expired",
    r"page not found",
    r"404",
    r"sorry,? this job",
    r"no longer accepting applications",
    r"requisition is closed",
    r"job is no longer",
]


async def check_posting_active_http(url: str, timeout: float = 15.0) -> dict[str, Any]:
    if not url or not url.startswith("http"):
        return {
            "active": False,
            "method": "http",
            "status_code": None,
            "reason": "invalid_url",
        }
    # Placeholder / test hosts are never openable
    low = url.lower()
    if (
        "example.com" in low
        or "example.org" in low
        or ".example-corp." in low
        or low.endswith(".test")
        or "://" in low
        and any(h in low for h in (".test/", ".test?", ".invalid/", "localhost"))
    ):
        if re.search(r"\.(test|invalid)(/|\?|$)", low) or "example-corp" in low or "localhost" in low:
            return {
                "active": False,
                "method": "http",
                "status_code": None,
                "reason": "placeholder_url",
            }
    try:
        async with httpx.AsyncClient(
            timeout=timeout, follow_redirects=True, headers={"User-Agent": "ApplyPilotBot/1.0"}
        ) as client:
            # Greenhouse: check Job Board API — careers ?gh_jid= pages often 200 empty
            from app.utils.greenhouse_urls import extract_greenhouse_ids, prefer_greenhouse_job_url

            board, jid = extract_greenhouse_ids(url)
            if jid:
                # Prefer board from URL; if only gh_jid, try common rewrite
                board_guess = board
                if not board_guess and "syndigo" in low:
                    board_guess = "syndigo"
                if board_guess:
                    api = f"https://boards-api.greenhouse.io/v1/boards/{board_guess}/jobs/{jid}"
                    api_resp = await client.get(api)
                    if api_resp.status_code == 404:
                        return {
                            "active": False,
                            "method": "greenhouse_api",
                            "status_code": 404,
                            "reason": "greenhouse_job_not_found",
                            "final_url": prefer_greenhouse_job_url(
                                absolute_url=url, board=board_guess, job_id=jid
                            ),
                        }
                    if api_resp.status_code < 400:
                        data = api_resp.json()
                        abs_u = prefer_greenhouse_job_url(
                            absolute_url=str(data.get("absolute_url") or url),
                            board=board_guess,
                            job_id=data.get("id") or jid,
                        )
                        return {
                            "active": True,
                            "method": "greenhouse_api",
                            "status_code": 200,
                            "reason": "ok",
                            "final_url": abs_u,
                            "title": data.get("title"),
                        }

            response = await client.get(url)
            status = response.status_code
            text = (response.text or "")[:8000].lower()
            if status >= 400:
                return {
                    "active": False,
                    "method": "http",
                    "status_code": status,
                    "reason": f"http_{status}",
                }
            for pat in CLOSED_PATTERNS:
                if re.search(pat, text):
                    return {
                        "active": False,
                        "method": "http",
                        "status_code": status,
                        "reason": f"closed_phrase:{pat}",
                    }
            # Empty careers filter pages (common on ?gh_jid= marketing URLs)
            if "gh_jid=" in low and (
                "no jobs that fit" in text
                or "no jobs match" in text
                or "there are no jobs" in text
            ):
                return {
                    "active": False,
                    "method": "http",
                    "status_code": status,
                    "reason": "careers_filter_empty",
                }
            return {
                "active": True,
                "method": "http",
                "status_code": status,
                "reason": "ok",
                "final_url": str(response.url),
            }
    except Exception as exc:  # noqa: BLE001
        return {
            "active": False,
            "method": "http",
            "status_code": None,
            "reason": str(exc)[:200],
        }


def interpret_playwright_result(payload: dict[str, Any]) -> dict[str, Any]:
    """Normalize local-agent Playwright verification payload."""
    active = bool(payload.get("active"))
    return {
        "active": active,
        "method": "playwright",
        "status_code": payload.get("status_code"),
        "reason": payload.get("reason") or ("ok" if active else "inactive"),
        "title": payload.get("title"),
        "final_url": payload.get("final_url"),
    }
