"""Hyderabad + Bangalore only — hard gate for crawl / verify / Jobs."""

from __future__ import annotations

import re

# Canonical city keys shown in the UI (tick boxes) — Hyd + Bangalore only
INDIA_CITIES: list[dict[str, str | list[str]]] = [
    {
        "key": "hyderabad",
        "label": "Hyderabad",
        "tokens": ["hyderabad", "secunderabad", "telangana"],
    },
    {
        "key": "bangalore",
        "label": "Bangalore",
        "tokens": ["bangalore", "bengaluru", "karnataka"],
    },
]

DEFAULT_SELECTED_CITIES = ["hyderabad", "bangalore"]

# Allowed place names for the hard eligibility gate
_ALLOWED_PLACE_TOKENS = [
    "hyderabad",
    "secunderabad",
    "telangana",
    "bangalore",
    "bengaluru",
    "karnataka",
]

# Used only for foreign-vs-India remote detection (not for eligibility alone)
INDIA_ANY_TOKENS = _ALLOWED_PLACE_TOKENS + ["india"]

FOREIGN_LOCATION_MARKERS = [
    "united states",
    "u.s.a",
    "u.s.",
    " usa",
    "usa ",
    "- us",
    " us ",
    "remote - us",
    "remote-us",
    "remote, us",
    "remote us",
    "us only",
    "us-only",
    "north america",
    "united kingdom",
    " u.k",
    " uk",
    "uk only",
    "europe",
    "emea",
    "canada",
    "australia",
    "germany",
    "france",
    "netherlands",
    "singapore only",
    "apac only",
]


def city_tokens(keys: list[str]) -> list[str]:
    tokens: list[str] = []
    keyset = {k.strip().lower() for k in keys if k.strip()}
    for city in INDIA_CITIES:
        if city["key"] in keyset:
            tokens.extend(list(city["tokens"]))  # type: ignore[arg-type]
    seen: set[str] = set()
    out: list[str] = []
    for t in tokens:
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out


def location_is_india(location: str, description: str = "") -> bool:
    """True when location/description mentions Hyderabad or Bangalore (or India)."""
    blob = f"{location} {description}".lower()
    return any(t in blob for t in INDIA_ANY_TOKENS)


def location_is_foreign_remote(location: str, description: str = "") -> bool:
    """True for Remote - US / UK / Canada style postings."""
    blob = f" {location} {description} ".lower()
    if location_is_india(location, description):
        return False
    return any(m in blob for m in FOREIGN_LOCATION_MARKERS)


_ALLOWED_PLACE = re.compile(
    r"\b(" + "|".join(_ALLOWED_PLACE_TOKENS) + r")\b",
    re.I,
)
# Same place names outside India
_FOREIGN_TWIN = re.compile(r"\b(pakistan|delhi,\s*(ny|new york|ca|la)|indianapolis)\b", re.I)
_BARE_REMOTE = re.compile(r"^\W*(remote|anywhere|worldwide)?\W*$", re.I)
# Bare remote / empty location: only if JD says role is in Hyd or Bangalore
_EXPLICIT_TARGET_CITY = re.compile(
    r"\b("
    r"remote\s*(-|,|in|within|from)\s*(hyderabad|bangalore|bengaluru)|"
    r"(position|role|job|office)\s+(is\s+)?(based|located|in)\s+"
    r"(in\s+)?(hyderabad|bangalore|bengaluru)|"
    r"office\s+location\s*[:\-]?\s*(hyderabad|bangalore|bengaluru)"
    r")\b",
    re.I,
)


def is_india_eligible_job(location: str, description: str = "", work_mode: str = "") -> bool:
    """
    Hard gate: Hyderabad or Bangalore / Bengaluru only.

    Location field decides. Description only counts when location is empty or
    bare 'Remote', and then it must name Hyderabad or Bangalore (not just India).
    """
    del work_mode  # kept for call-site compatibility
    loc = (location or "").strip()
    if location_is_foreign_remote(loc, ""):
        return False
    # e.g. "Hyderabad, Pakistan" — place name twin outside India
    if _FOREIGN_TWIN.search(loc):
        return False
    for part in re.split(r"[;|/,]|\bor\b", loc):
        part = part.strip()
        if not part:
            continue
        if _FOREIGN_TWIN.search(part):
            continue
        if _ALLOWED_PLACE.search(part):
            return True
    if _BARE_REMOTE.match(loc) or not loc:
        return bool(_EXPLICIT_TARGET_CITY.search(description or ""))
    return False


def location_matches_cities(location: str, city_keys: list[str], description: str = "") -> bool:
    if not city_keys:
        return is_india_eligible_job(location, description)
    if not is_india_eligible_job(location, description):
        return False
    blob = f"{location} {description}".lower()
    tokens = city_tokens(city_keys)
    return any(t in blob for t in tokens)
