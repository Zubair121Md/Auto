"""Parse and compare Indian LPA (Lakhs Per Annum) salary figures."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional


LPA_PATTERNS = [
    # 8-12 LPA, 8 to 12 LPA, 8 – 12 LPA
    re.compile(
        r"(?P<min>\d+(?:\.\d+)?)\s*[-–—to]+\s*(?P<max>\d+(?:\.\d+)?)\s*"
        r"(?:LPA|L\.P\.A\.|lakhs?\s*(?:per\s*)?annum|lacs?\s*(?:per\s*)?annum)",
        re.IGNORECASE,
    ),
    # up to 15 LPA / max 15 LPA
    re.compile(
        r"(?:up\s*to|max(?:imum)?)\s*(?P<max>\d+(?:\.\d+)?)\s*"
        r"(?:LPA|L\.P\.A\.|lakhs?\s*(?:per\s*)?annum|lacs?\s*(?:per\s*)?annum)",
        re.IGNORECASE,
    ),
    # 10+ LPA
    re.compile(
        r"(?P<min>\d+(?:\.\d+)?)\s*\+\s*"
        r"(?:LPA|L\.P\.A\.|lakhs?\s*(?:per\s*)?annum|lacs?\s*(?:per\s*)?annum)",
        re.IGNORECASE,
    ),
    # single: 12 LPA / CTC 12 LPA
    re.compile(
        r"(?:CTC|salary|compensation)?\s*:?\s*(?P<single>\d+(?:\.\d+)?)\s*"
        r"(?:LPA|L\.P\.A\.|lakhs?\s*(?:per\s*)?annum|lacs?\s*(?:per\s*)?annum)",
        re.IGNORECASE,
    ),
    # ₹12,00,000 / Rs. 1200000 → convert to LPA
    re.compile(
        r"(?:₹|Rs\.?|INR)\s*(?P<inr>\d[\d,]*)",
        re.IGNORECASE,
    ),
]


@dataclass
class LpaRange:
    min_lpa: Optional[float]
    max_lpa: Optional[float]
    raw_match: str
    currency: str = "INR"


@dataclass
class LpaFitResult:
    status: str  # match | below_target | above_target | unknown | missing_jd
    explanation: str
    jd_lpa: Optional[LpaRange]
    target_min: Optional[float]
    target_max: Optional[float]


def _inr_to_lpa(amount: float) -> float:
    return round(amount / 100_000, 2)


def extract_lpa_from_text(text: str) -> Optional[LpaRange]:
    if not text or not text.strip():
        return None

    for pattern in LPA_PATTERNS:
        match = pattern.search(text)
        if not match:
            continue
        groups = match.groupdict()
        raw = match.group(0).strip()

        if "inr" in groups and groups["inr"]:
            cleaned = re.sub(r"[^\d]", "", groups["inr"])
            if not cleaned:
                continue
            try:
                digits = float(cleaned)
            except ValueError:
                continue
            # Ignore tiny matches that are unlikely to be annual CTC
            if digits < 100_000:
                continue
            lpa = _inr_to_lpa(digits)
            return LpaRange(min_lpa=lpa, max_lpa=lpa, raw_match=raw)

        if groups.get("min") and groups.get("max"):
            return LpaRange(
                min_lpa=float(groups["min"]),
                max_lpa=float(groups["max"]),
                raw_match=raw,
            )
        if groups.get("max") and not groups.get("min"):
            return LpaRange(min_lpa=None, max_lpa=float(groups["max"]), raw_match=raw)
        if groups.get("min") and not groups.get("max"):
            return LpaRange(min_lpa=float(groups["min"]), max_lpa=None, raw_match=raw)
        if groups.get("single"):
            value = float(groups["single"])
            return LpaRange(min_lpa=value, max_lpa=value, raw_match=raw)

    return None


def compare_lpa_to_target(
    jd_text: str,
    target_min: Optional[float],
    target_max: Optional[float],
    accept_below_target: bool = False,
) -> LpaFitResult:
    jd_lpa = extract_lpa_from_text(jd_text)

    if target_min is None and target_max is None:
        return LpaFitResult(
            status="unknown",
            explanation="No target LPA set for this role profile.",
            jd_lpa=jd_lpa,
            target_min=target_min,
            target_max=target_max,
        )

    if jd_lpa is None:
        return LpaFitResult(
            status="missing_jd",
            explanation="Job description does not clearly state LPA/salary.",
            jd_lpa=None,
            target_min=target_min,
            target_max=target_max,
        )

    jd_high = jd_lpa.max_lpa if jd_lpa.max_lpa is not None else jd_lpa.min_lpa
    jd_low = jd_lpa.min_lpa if jd_lpa.min_lpa is not None else jd_lpa.max_lpa

    if target_min is not None and jd_high is not None and jd_high < target_min:
        if accept_below_target:
            return LpaFitResult(
                status="below_target",
                explanation=(
                    f"JD offers up to {jd_high} LPA, below your minimum "
                    f"{target_min} LPA — allowed because you accept below-target."
                ),
                jd_lpa=jd_lpa,
                target_min=target_min,
                target_max=target_max,
            )
        return LpaFitResult(
            status="below_target",
            explanation=(
                f"JD offers up to {jd_high} LPA, below your minimum {target_min} LPA."
            ),
            jd_lpa=jd_lpa,
            target_min=target_min,
            target_max=target_max,
        )

    if target_max is not None and jd_low is not None and jd_low > target_max:
        return LpaFitResult(
            status="above_target",
            explanation=(
                f"JD starts at {jd_low} LPA, above your max target {target_max} LPA."
            ),
            jd_lpa=jd_lpa,
            target_min=target_min,
            target_max=target_max,
        )

    band = f"{jd_lpa.min_lpa or '?'}–{jd_lpa.max_lpa or '?'} LPA"
    target = f"{target_min or '?'}–{target_max or '?'} LPA"
    return LpaFitResult(
        status="match",
        explanation=f"JD salary ({band}) overlaps your target ({target}).",
        jd_lpa=jd_lpa,
        target_min=target_min,
        target_max=target_max,
    )
