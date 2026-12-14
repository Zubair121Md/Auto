"""India-first city vocabulary for filtering and matching."""

from __future__ import annotations

import re

# Canonical city keys shown in the UI (tick boxes)
INDIA_CITIES: list[dict[str, str | list[str]]] = [
    {"key": "hyderabad", "label": "Hyderabad", "tokens": ["hyderabad", "secunderabad", "telangana"]},
    {
        "key": "bangalore",
        "label": "Bangalore",
        "tokens": ["bangalore", "bengaluru", "karnataka"],
    },
    {"key": "chennai", "label": "Chennai", "tokens": ["chennai", "madras", "tamil nadu"]},
    {"key": "mumbai", "label": "Mumbai", "tokens": ["mumbai", "bombay", "navi mumbai", "maharashtra"]},
    {"key": "pune", "label": "Pune", "tokens": ["pune"]},
    {
        "key": "delhi_ncr",
        "label": "Delhi / NCR",
        "tokens": ["delhi", "new delhi", "ncr", "noida", "gurgaon", "gurugram", "faridabad", "ghaziabad"],
    },
    {"key": "kolkata", "label": "Kolkata", "tokens": ["kolkata", "calcutta", "west bengal"]},
    {"key": "ahmedabad", "label": "Ahmedabad", "tokens": ["ahmedabad", "gujarat"]},
    {
        "key": "remote_india",
        "label": "Remote (India)",
        "tokens": ["remote india", "india remote", "remote - india", "remote, india"],
    },
]

DEFAULT_SELECTED_CITIES = ["hyderabad", "bangalore"]

INDIA_ANY_TOKENS = [
    "india",
    "hyderabad",
    "secunderabad",
    "bangalore",
    "bengaluru",
    "chennai",
    "mumbai",
    "pune",
    "delhi",
    "noida",
    "gurgaon",
    "gurugram",
    "kolkata",
    "ahmedabad",
    "jaipur",
    "chandigarh",
    "kochi",
    "coimbatore",
    "indore",
    "lucknow",
    "bhubaneswar",
    "trivandrum",
    "thiruvananthapuram",
    "mysore",
    "mysuru",
]

# Explicit non-India geo markers (Remote - US, United Kingdom, etc.)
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
    """True when location/description clearly mentions an India place or 'India'."""
    blob = f"{location} {description}".lower()
    return any(t in blob for t in INDIA_ANY_TOKENS)


def location_is_foreign_remote(location: str, description: str = "") -> bool:
    """True for Remote - US / UK / Canada style postings (not India-eligible)."""
    blob = f" {location} {description} ".lower()
    if location_is_india(location, description):
        return False
    return any(m in blob for m in FOREIGN_LOCATION_MARKERS)


_INDIA_PLACE = re.compile(
    r"\b("
    + "|".join(
        INDIA_ANY_TOKENS
        + [
            "bombay",
            "madras",
            "calcutta",
            "karnataka",
            "telangana",
            "maharashtra",
            "tamil nadu",
            "ncr",
            "faridabad",
            "ghaziabad",
        ]
    )
    + r")\b",
    re.I,
)
# Same place names outside India
_FOREIGN_TWIN = re.compile(r"\b(pakistan|delhi,\s*(ny|new york|ca|la)|indianapolis)\b", re.I)
_BARE_REMOTE = re.compile(r"^\W*(remote|anywhere|worldwide)?\W*$", re.I)
_EXPLICIT_INDIA = re.compile(
    r"\b(remote\s*(-|,|in|within|from)\s*india|"
    r"(position|role|job) is (based|located) in (india|bengaluru|bangalore))\b",
    re.I,
)


def is_india_eligible_job(location: str, description: str = "", work_mode: str = "") -> bool:
    """
    The location field decides. The description only counts when the location
    is empty or bare 'Remote', and then it must state the role is in India.
    """
    loc = (location or "").strip()
    # Reject clear foreign markers on the location itself first
    if location_is_foreign_remote(loc, ""):
        return False
    for part in re.split(r"[;|/]|\bor\b", loc):
        part = part.strip()
        if not part:
            continue
        if _FOREIGN_TWIN.search(part):
            continue
        if _INDIA_PLACE.search(part):
            return True
    if _BARE_REMOTE.match(loc) or not loc:
        return bool(_EXPLICIT_INDIA.search(description or ""))
    return False


def location_matches_cities(location: str, city_keys: list[str], description: str = "") -> bool:
    if not city_keys:
        return is_india_eligible_job(location, description)
    if not is_india_eligible_job(location, description):
        return False
    blob = f"{location} {description}".lower()
    tokens = city_tokens(city_keys)
    if "remote_india" in {k.lower() for k in city_keys}:
        if ("remote" in blob or "work from home" in blob or "wfh" in blob) and location_is_india(
            location, description
        ):
            return True
    return any(
        t in blob for t in tokens if t not in {"remote", "work from home", "wfh", "india"}
    ) or (
        "india" in blob and any(k != "remote_india" for k in city_keys)
    )
