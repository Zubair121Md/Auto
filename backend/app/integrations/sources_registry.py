"""Honest registry of job sources and how ApplyPilot may access them.

Continuous discovery uses official/public APIs only.
We do NOT scrape LinkedIn/Naukri behind login or bypass CAPTCHA/MFA.
"""

from __future__ import annotations

from datetime import datetime, timezone

SOURCE_CATALOG = [
    {
        "source_name": "remotive",
        "display_name": "Remotive",
        "access_method": "official_public_api",
        "status": "Available",
        "enabled": True,
        "base_url": "https://remotive.com/api/remote-jobs",
        "reason": "Official public API — remote/worldwide. Runs on the 24/7 scheduler.",
        "configuration_json": {
            "docs": "https://remotive.com/api/remote-jobs",
            "locations_hint": ["Remote", "Worldwide"],
            "continuous": True,
        },
    },
    {
        "source_name": "arbeitnow",
        "display_name": "Arbeitnow",
        "access_method": "official_public_api",
        "status": "Available",
        "enabled": True,
        "base_url": "https://www.arbeitnow.com/api/job-board-api",
        "reason": "Public job-board API. Included in continuous discovery.",
        "configuration_json": {
            "docs": "https://www.arbeitnow.com/api/job-board-api",
            "continuous": True,
        },
    },
    {
        "source_name": "greenhouse",
        "display_name": "Greenhouse",
        "access_method": "official_public_api",
        "status": "Available",
        "enabled": True,
        "base_url": "https://boards-api.greenhouse.io",
        "reason": "Public Job Board API across company boards. Continuous discovery enabled.",
        "configuration_json": {
            "docs": "https://developers.greenhouse.io/job-board.html",
            "continuous": True,
        },
    },
    {
        "source_name": "lever",
        "display_name": "Lever",
        "access_method": "official_public_api",
        "status": "Available",
        "enabled": True,
        "base_url": "https://api.lever.co/v0/postings",
        "reason": "Public postings API for Lever-hosted careers. Continuous discovery enabled.",
        "configuration_json": {
            "docs": "https://github.com/lever/postings-api",
            "continuous": True,
        },
    },
    {
        "source_name": "adzuna",
        "display_name": "Adzuna",
        "access_method": "official_api_key",
        "status": "Requires configuration",
        "enabled": True,
        "base_url": "https://developer.adzuna.com",
        "reason": "Official search API. Set ADZUNA_APP_ID + ADZUNA_APP_KEY to enable India/US search.",
        "configuration_json": {
            "docs": "https://developer.adzuna.com",
            "setup": "ADZUNA_APP_ID / ADZUNA_APP_KEY",
            "locations_hint": ["India", "United States", "Canada", "UAE"],
            "continuous": True,
        },
    },
    {
        "source_name": "manual_import",
        "display_name": "Manual URL / paste",
        "access_method": "user_provided",
        "status": "Available",
        "enabled": True,
        "base_url": None,
        "reason": "Fallback for any listing URL (optional — not required for continuous discovery).",
        "configuration_json": {"supports": ["url", "pasted_description"]},
    },
    {
        "source_name": "naukri",
        "display_name": "Naukri",
        "access_method": "not_supported_scrape",
        "status": "Unavailable",
        "enabled": False,
        "base_url": "https://www.naukri.com",
        "reason": (
            "No official partner API. Continuous scraping behind login is not supported "
            "(terms / bot protections). Use Greenhouse/Lever/Adzuna/Remotive instead, or paste a URL."
        ),
        "configuration_json": {"locations_hint": ["India"]},
    },
    {
        "source_name": "linkedin",
        "display_name": "LinkedIn Jobs",
        "access_method": "not_supported_scrape",
        "status": "Unavailable",
        "enabled": False,
        "base_url": "https://www.linkedin.com/jobs",
        "reason": (
            "LinkedIn forbids unauthorized scraping/automation. Official partner APIs only. "
            "Not enabled for 24/7 scrape."
        ),
        "configuration_json": {},
    },
    {
        "source_name": "indeed",
        "display_name": "Indeed",
        "access_method": "requires_publisher_api",
        "status": "Requires configuration",
        "enabled": False,
        "base_url": "https://www.indeed.com",
        "reason": "Needs Indeed Publisher credentials. Prefer Adzuna for aggregated search.",
        "configuration_json": {},
    },
]


def reviewed_at() -> datetime:
    return datetime.now(timezone.utc)
