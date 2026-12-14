"""Keep only 0–2 years experience roles (fresher / junior)."""

from __future__ import annotations

import re
from typing import Optional

# Hard cap: roles that require more than this are hidden / not verified
MAX_YOE = 2

EXPERIENCE_PATTERNS = [
    re.compile(
        r"(?P<min>\d+)\s*[-–—to]+\s*(?P<max>\d+)\s*\+?\s*years?(?:\s+of)?(?:\s+experience)?",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?P<min>\d+)\+\s*years?(?:\s+of)?(?:\s+experience)?",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:at\s+least|minimum(?:\s+of)?|min(?:imum)?\.?)\s*(?P<min>\d+)\s*years?(?:\s+of)?(?:\s+experience)?",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?P<min>\d+)\s*years?(?:\s+of)?\s+experience",
        re.IGNORECASE,
    ),
    re.compile(
        r"experience\s*(?:of|:)?\s*(?P<min>\d+)\s*[-–—to]+\s*(?P<max>\d+)\s*years?",
        re.IGNORECASE,
    ),
    re.compile(
        r"experience\s*(?:of|:)?\s*(?P<min>\d+)\+?\s*years?",
        re.IGNORECASE,
    ),
]

_JUNIOR = re.compile(
    r"\b("
    r"fresher|freshers|intern|internship|trainee|graduate|campus\s+hire|"
    r"entry[- ]level|junior|associate\s+intern|0\s*[-–to]+\s*1|"
    r"0\s*[-–to]+\s*2|1\s*[-–to]+\s*2|up\s+to\s+2\s*years?"
    r")\b",
    re.I,
)
_SENIOR = re.compile(
    r"\b("
    r"senior|sr\.?|lead|principal|staff|director|architect|manager|"
    r"head\s+of|vp\b|vice\s+president|chief\b|staff\s+engineer|lmts|pmts|smts|sme|experts?"
    r")\b",
    re.I,
)


def parse_experience_years(
    title: str = "", description: str = ""
) -> tuple[Optional[int], Optional[int]]:
    """Return (min_years, max_years) from title/JD text."""
    blob = f"{title}\n{description}"
    for pat in EXPERIENCE_PATTERNS:
        m = pat.search(blob)
        if not m:
            continue
        groups = m.groupdict()
        exp_min = int(groups["min"]) if groups.get("min") else None
        exp_max = int(groups["max"]) if groups.get("max") else None
        if exp_max is None and exp_min is not None and "+" in m.group(0):
            # "6+ years" → min=6, no upper bound
            pass
        return exp_min, exp_max
    return None, None


def is_junior_experience_job(
    title: str = "",
    description: str = "",
    experience_min: Optional[int] = None,
    experience_max: Optional[int] = None,
) -> bool:
    """
    True only for 0–2 YOE roles.

    - Explicit min > 2 (e.g. 6+ years) → reject
    - Range with max > 2 (e.g. 2–4, 3–8) → reject
    - Explicit min/max within 0–2 → accept
    - No numbers: accept junior/fresher cues; reject senior titles; else soft-accept
      only when the JD does not demand multi-year experience wording we failed to parse
    """
    title = title or ""
    description = description or ""
    exp_min = experience_min
    exp_max = experience_max
    if exp_min is None and exp_max is None:
        exp_min, exp_max = parse_experience_years(title, description)

    blob = f"{title}\n{description}"

    if exp_min is not None and exp_min > MAX_YOE:
        return False
    if exp_max is not None and exp_max > MAX_YOE:
        return False
    # "2+ years" / "3+ years" are mid+ — not 0–2
    if exp_min is not None and exp_max is None and re.search(
        rf"\b{exp_min}\+\s*years?", blob, re.I
    ):
        if exp_min >= 2:
            return False
    if exp_min is not None and exp_min <= MAX_YOE:
        return True

    if _JUNIOR.search(blob):
        return True
    if _SENIOR.search(title):
        return False
    # Years mentioned but not parsed cleanly → keep out of junior feed
    if re.search(r"\b\d+\s*\+?\s*years?\b", blob, re.I) and re.search(
        r"experience", blob, re.I
    ):
        return False
    return True
