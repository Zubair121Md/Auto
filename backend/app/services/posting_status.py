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
    try:
        async with httpx.AsyncClient(
            timeout=timeout, follow_redirects=True, headers={"User-Agent": "ApplyPilotBot/1.0"}
        ) as client:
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
            return {
                "active": True,
                "method": "http",
                "status_code": status,
                "reason": "ok",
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
