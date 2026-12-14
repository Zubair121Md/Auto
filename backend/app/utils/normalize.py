from __future__ import annotations

import hashlib
import re
from datetime import datetime
from typing import Any, Optional
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from app.utils.lpa import extract_lpa_from_text


TRACKING_PARAMS = {
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "fbclid",
    "gclid",
    "ref",
}


def canonicalize_url(url: str) -> str:
    if not url:
        return ""
    parsed = urlparse(url.strip())
    host = (parsed.netloc or "").lower().removeprefix("www.")
    if host in {"example.com", "example.org", "example.net", "example.edu"}:
        return ""
    if host.endswith(".test") or host.endswith(".invalid") or host.endswith(".localhost"):
        return ""
    if "example-corp" in host:
        return ""
    query = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=True)
        if k.lower() not in TRACKING_PARAMS
    ]
    # Rewrite marketing Greenhouse embeds to the real board job URL
    from app.utils.greenhouse_urls import prefer_greenhouse_job_url

    rebuilt = urlunparse(
        parsed._replace(
            scheme=parsed.scheme.lower() or "https",
            netloc=parsed.netloc.lower(),
            path=parsed.path.rstrip("/") or "/",
            query=urlencode(query),
            fragment="",
        )
    )
    preferred = prefer_greenhouse_job_url(absolute_url=rebuilt)
    return preferred or rebuilt


def content_hash(
    title: str, company: str, location: str, description: str, url: str = ""
) -> str:
    blob = "|".join(
        [
            (title or "").strip().lower(),
            (company or "").strip().lower(),
            (location or "").strip().lower(),
            re.sub(r"\s+", " ", (description or "").strip().lower())[:2000],
            canonicalize_url(url),
        ]
    )
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def infer_work_mode(location: str, description: str) -> str:
    text = f"{location} {description}".lower()
    if "hybrid" in text:
        return "hybrid"
    if "on-site" in text or "onsite" in text or "in-office" in text:
        return "onsite"
    if "remote" in text or "work from home" in text or "wfh" in text:
        return "remote"
    return "unknown"


def infer_employment_type(text: str) -> str:
    lower = (text or "").lower()
    if "intern" in lower:
        return "internship"
    if "contract" in lower or "freelance" in lower:
        return "contract"
    if "part-time" in lower or "part time" in lower:
        return "part_time"
    if "full-time" in lower or "full time" in lower:
        return "full_time"
    return "unknown"


DESC_MAX_CHARS = 8000


def strip_html(text: str) -> str:
    cleaned = re.sub(r"<[^>]+>", " ", text or "")
    return re.sub(r"\s+", " ", cleaned).strip()


def normalize_job(raw: dict[str, Any]) -> dict[str, Any]:
    title = (raw.get("job_title") or "").strip()
    company = (raw.get("company_name") or "").strip()
    location = (raw.get("location") or "").strip()
    description = strip_html(raw.get("description_text") or "")[:DESC_MAX_CHARS]
    url = canonicalize_url(raw.get("canonical_url") or "")
    try:
        lpa = extract_lpa_from_text(
            f"{title}\n{description}\n{raw.get('salary_text') or ''}"
        )
    except Exception:  # noqa: BLE001
        lpa = None

    salary_min = raw.get("salary_min")
    salary_max = raw.get("salary_max")
    salary_currency = raw.get("salary_currency")
    salary_unit = raw.get("salary_unit")
    lpa_min = raw.get("lpa_min")
    lpa_max = raw.get("lpa_max")

    if lpa:
        lpa_min = lpa.min_lpa if lpa_min is None else lpa_min
        lpa_max = lpa.max_lpa if lpa_max is None else lpa_max
        salary_currency = salary_currency or "INR"
        salary_unit = salary_unit or "LPA"
        salary_min = lpa_min if salary_min is None else salary_min
        salary_max = lpa_max if salary_max is None else salary_max

    from app.utils.experience_gate import parse_experience_years

    exp_min = raw.get("experience_min")
    exp_max = raw.get("experience_max")
    parsed_min, parsed_max = parse_experience_years(title, description)
    if exp_min is None:
        exp_min = parsed_min
    if exp_max is None:
        exp_max = parsed_max

    return {
        "source_name": raw.get("source_name") or "manual_import",
        "source_job_id": raw.get("source_job_id"),
        "canonical_url": url or raw.get("canonical_url") or "about:blank",
        "company_name": company or "Unknown",
        "job_title": title or "Untitled role",
        "location": location or "Unknown",
        "work_mode": raw.get("work_mode")
        or infer_work_mode(location, description),
        "employment_type": raw.get("employment_type")
        or infer_employment_type(f"{title} {description}"),
        "experience_min": exp_min,
        "experience_max": exp_max,
        "salary_min": salary_min,
        "salary_max": salary_max,
        "salary_currency": salary_currency,
        "salary_unit": salary_unit,
        "lpa_min": lpa_min,
        "lpa_max": lpa_max,
        "description_text": description,
        "posted_at": _parse_dt(raw.get("posted_at")),
        "status": raw.get("status") or "active",
        "content_hash": content_hash(title, company, location, description, url),
        "raw_source_metadata_json": raw.get("source_metadata") or {},
    }


def _parse_dt(value: Any) -> Optional[datetime]:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value
    text = str(value).replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


def location_matches(job_location: str, preferred: list[str]) -> Optional[bool]:
    if not preferred:
        return None
    loc = (job_location or "").lower()
    for pref in preferred:
        p = pref.lower().strip()
        if not p:
            continue
        if p == "remote" and "remote" in loc:
            return True
        if p in loc:
            return True
        # country aliases
        aliases = {
            "india": ["india", "bengaluru", "bangalore", "hyderabad", "chennai", "mumbai", "pune", "delhi", "gurgaon", "noida"],
            "united states": ["united states", "usa", "u.s.", "california", "new york", "texas", "remote-usa"],
            "canada": ["canada", "toronto", "vancouver", "montreal"],
            "united arab emirates": ["uae", "dubai", "abu dhabi", "united arab emirates"],
        }
        for alias in aliases.get(p, []):
            if alias in loc:
                return True
    return False
