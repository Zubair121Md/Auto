"""India-first city vocabulary for filtering and matching."""

from __future__ import annotations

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
    {"key": "remote_india", "label": "Remote (India)", "tokens": ["remote", "work from home", "wfh", "india"]},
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


def city_tokens(keys: list[str]) -> list[str]:
    tokens: list[str] = []
    keyset = {k.strip().lower() for k in keys if k.strip()}
    for city in INDIA_CITIES:
        if city["key"] in keyset:
            tokens.extend(list(city["tokens"]))  # type: ignore[arg-type]
    # de-dupe
    seen: set[str] = set()
    out: list[str] = []
    for t in tokens:
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out


def location_is_india(location: str, description: str = "") -> bool:
    blob = f"{location} {description}".lower()
    return any(t in blob for t in INDIA_ANY_TOKENS)


def location_matches_cities(location: str, city_keys: list[str], description: str = "") -> bool:
    if not city_keys:
        return location_is_india(location, description)
    blob = f"{location} {description}".lower()
    tokens = city_tokens(city_keys)
    if "remote_india" in {k.lower() for k in city_keys}:
        # remote + india signal, or plain remote when other India cities also selected
        if "remote" in blob or "work from home" in blob or "wfh" in blob:
            if "india" in blob or any(
                t in blob for t in INDIA_ANY_TOKENS if t not in {"remote", "work from home", "wfh"}
            ):
                return True
            # Allow global remote only if remote_india alone isn't enough — prefer India signal
            if len(city_keys) == 1:
                return "remote" in blob
    return any(t in blob for t in tokens if t not in {"remote", "work from home", "wfh", "india"}) or (
        "india" in blob and any(k != "remote_india" for k in city_keys)
    )
