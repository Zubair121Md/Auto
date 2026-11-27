"""Honest registry of job sources and how ApplyPilot may access them.

We do NOT scrape behind login, bypass CAPTCHA/MFA, or invent private APIs.
"""

from __future__ import annotations

from datetime import datetime, timezone

SOURCE_CATALOG = [
    {
        "source_name": "manual_import",
        "display_name": "Manual URL / paste",
        "access_method": "user_provided",
        "status": "Available",
        "enabled": True,
        "base_url": None,
        "reason": "You paste a job URL or description. Works for any site.",
        "configuration_json": {"supports": ["url", "pasted_description"]},
    },
    {
        "source_name": "remotive",
        "display_name": "Remotive (public API)",
        "access_method": "official_public_api",
        "status": "Available",
        "enabled": True,
        "base_url": "https://remotive.com/api/remote-jobs",
        "reason": "Official public JSON API for remote jobs. Good for Remote / worldwide.",
        "configuration_json": {
            "docs": "https://remotive.com/api/remote-jobs",
            "locations_hint": ["Remote", "Worldwide"],
        },
    },
    {
        "source_name": "company_careers",
        "display_name": "Company career pages",
        "access_method": "manual_or_permitted_fetch",
        "status": "Manual import",
        "enabled": True,
        "base_url": None,
        "reason": (
            "Paste career-page URLs or descriptions. Automated fetch only where the "
            "site's terms allow and after review."
        ),
        "configuration_json": {},
    },
    {
        "source_name": "naukri",
        "display_name": "Naukri",
        "access_method": "manual_import_only",
        "status": "Manual import",
        "enabled": False,
        "base_url": "https://www.naukri.com",
        "reason": (
            "No official ApplyPilot partner API. Use Manual import with Naukri job URLs. "
            "Automated scraping is not enabled."
        ),
        "configuration_json": {
            "locations_hint": ["India", "Remote India"],
            "example_search": "https://www.naukri.com/business-analyst-jobs",
        },
    },
    {
        "source_name": "linkedin",
        "display_name": "LinkedIn Jobs",
        "access_method": "manual_import_only",
        "status": "Manual import",
        "enabled": False,
        "base_url": "https://www.linkedin.com/jobs",
        "reason": (
            "LinkedIn restricts automated access. Paste job links into Manual import. "
            "Official partner APIs require LinkedIn approval."
        ),
        "configuration_json": {
            "locations_hint": ["India", "United States", "Canada", "UAE", "Remote"],
            "example_search": "https://www.linkedin.com/jobs/search/?keywords=python%20developer",
        },
    },
    {
        "source_name": "indeed",
        "display_name": "Indeed",
        "access_method": "requires_publisher_api",
        "status": "Requires configuration",
        "enabled": False,
        "base_url": "https://www.indeed.com",
        "reason": (
            "Indeed Publisher API needs your own publisher credentials. Until configured, "
            "paste Indeed job URLs via Manual import."
        ),
        "configuration_json": {
            "locations_hint": ["India", "United States", "Canada", "Remote"],
            "setup": "Add Indeed Publisher API key in Settings when you have one.",
        },
    },
    {
        "source_name": "glassdoor",
        "display_name": "Glassdoor",
        "access_method": "manual_import_only",
        "status": "Manual import",
        "enabled": False,
        "base_url": "https://www.glassdoor.com",
        "reason": "No open job-search API for this app. Use Manual import.",
        "configuration_json": {},
    },
    {
        "source_name": "wellfound",
        "display_name": "Wellfound (AngelList)",
        "access_method": "manual_import_only",
        "status": "Manual import",
        "enabled": False,
        "base_url": "https://wellfound.com",
        "reason": "Use Manual import for startup roles unless an official API is added later.",
        "configuration_json": {"locations_hint": ["Remote", "United States", "India"]},
    },
    {
        "source_name": "cisco_careers",
        "display_name": "Cisco Careers",
        "access_method": "manual_import_only",
        "status": "Manual import",
        "enabled": False,
        "base_url": "https://jobs.cisco.com",
        "reason": (
            "Company career site — paste job URLs. Do not reverse-engineer private APIs."
        ),
        "configuration_json": {},
    },
    {
        "source_name": "adzuna",
        "display_name": "Adzuna",
        "access_method": "official_api_key",
        "status": "Requires configuration",
        "enabled": False,
        "base_url": "https://developer.adzuna.com",
        "reason": "Official API available with free app_id/app_key. Not configured yet.",
        "configuration_json": {
            "setup": "Set ADZUNA_APP_ID and ADZUNA_APP_KEY in .env when ready.",
            "locations_hint": ["India", "United States", "Canada", "UAE"],
        },
    },
]


def reviewed_at() -> datetime:
    return datetime.now(timezone.utc)
