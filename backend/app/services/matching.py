from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Optional

from app.models.candidate import RoleProfile
from app.utils.lpa import compare_lpa_to_target
from app.utils.normalize import location_matches

# Case-insensitive term families (analyst == Analyst == business analyst, etc.)
TERM_SYNONYMS: dict[str, list[str]] = {
    "analyst": ["analyst", "analytics", "analysis", "business analyst", "data analyst", "ba"],
    "business analyst": ["business analyst", "ba", "business analysis", "systems analyst"],
    "data analyst": ["data analyst", "analytics", "bi analyst", "reporting analyst"],
    "python": ["python", "python3", "django", "fastapi", "flask"],
    "developer": ["developer", "software engineer", "sde", "programmer", "engineer"],
    "software": ["software", "software engineer", "sde", "developer"],
}


@dataclass
class RoleMatchResult:
    role: RoleProfile
    score: float
    eligibility_status: str
    strengths: list[str]
    gaps: list[str]
    explanation: str
    score_breakdown: dict[str, Any]
    lpa_status: str
    lpa_explanation: str


def _text_blob(job: dict[str, Any]) -> str:
    raw = " ".join(
        [
            str(job.get("job_title") or ""),
            str(job.get("description_text") or ""),
            str(job.get("company_name") or ""),
            str(job.get("location") or ""),
        ]
    )
    # Strip simple HTML then lowercase for case-insensitive matching
    cleaned = re.sub(r"<[^>]+>", " ", raw)
    return re.sub(r"\s+", " ", cleaned).lower()


def _term_matches(term: str, blob: str) -> bool:
    t = term.strip().lower()
    if not t:
        return False
    if t in blob:
        return True
    for syn in TERM_SYNONYMS.get(t, []):
        if syn in blob:
            return True
    # whole-word fallback for short tokens like "ba"
    return bool(re.search(rf"\b{re.escape(t)}\b", blob))


def score_role_against_job(role: RoleProfile, job: dict[str, Any]) -> RoleMatchResult:
    blob = _text_blob(job)
    strengths: list[str] = []
    gaps: list[str] = []
    breakdown: dict[str, Any] = {}

    # Keyword hit (case-insensitive + synonyms)
    keyword_hits = 0
    for kw in role.must_have_keywords_json or []:
        if _term_matches(str(kw), blob):
            keyword_hits += 1
            strengths.append(f"Keyword: {kw}")
    keyword_score = (
        (keyword_hits / max(len(role.must_have_keywords_json), 1)) * 100
        if role.must_have_keywords_json
        else 40.0
    )
    breakdown["keywords"] = round(keyword_score, 1)

    # Required skills
    req = [str(s) for s in (role.required_skills_json or [])]
    req_hits = [s for s in req if _term_matches(s, blob)]
    req_miss = [s for s in req if not _term_matches(s, blob)]
    strengths.extend([f"Skill: {s}" for s in req_hits])
    gaps.extend([f"Missing mentioned skill: {s}" for s in req_miss])
    skill_score = (len(req_hits) / max(len(req), 1)) * 100 if req else 50.0
    breakdown["required_skills"] = round(skill_score, 1)

    pref = [str(s) for s in (role.preferred_skills_json or [])]
    pref_hits = [s for s in pref if _term_matches(s, blob)]
    if pref_hits:
        strengths.extend([f"Preferred: {s}" for s in pref_hits])
    pref_score = (len(pref_hits) / max(len(pref), 1)) * 100 if pref else 50.0
    breakdown["preferred_skills"] = round(pref_score, 1)

    # Location
    loc_ok = location_matches(str(job.get("location") or ""), list(role.locations_json or []))
    if loc_ok is True:
        location_score = 100.0
        strengths.append(f"Location fit: {job.get('location')}")
    elif loc_ok is False:
        location_score = 20.0
        gaps.append(f"Location may not match preferences: {job.get('location')}")
    else:
        location_score = 50.0
    breakdown["location"] = location_score

    # India-first market boost when role prefers India / Remote
    prefs = [str(p).lower() for p in (role.locations_json or [])]
    if any(p in {"india", "remote"} for p in prefs):
        india_hit = location_matches(str(job.get("location") or ""), ["India", "Remote"])
        if india_hit:
            strengths.append("India / remote market fit")
            breakdown["market"] = 100.0
        else:
            breakdown["market"] = 40.0

    # Exclude keywords
    for bad in role.exclude_keywords_json or []:
        if _term_matches(str(bad), blob):
            gaps.append(f"Excluded keyword present: {bad}")
            breakdown["excluded"] = 0
            return RoleMatchResult(
                role=role,
                score=0.0,
                eligibility_status="not_eligible",
                strengths=strengths,
                gaps=gaps,
                explanation=f"Excluded by keyword '{bad}' for {role.name}.",
                score_breakdown=breakdown,
                lpa_status="unknown",
                lpa_explanation="",
            )

    # LPA
    desc = str(job.get("description_text") or "")
    if job.get("lpa_min") or job.get("lpa_max"):
        synthetic = f"{job.get('lpa_min') or job.get('lpa_max')}-{job.get('lpa_max') or job.get('lpa_min')} LPA"
        desc = f"{desc}\n{synthetic}"
    lpa = compare_lpa_to_target(
        desc,
        role.target_lpa_min,
        role.target_lpa_max,
        role.accept_below_target,
    )
    if lpa.status == "match":
        lpa_score = 100.0
        strengths.append(lpa.explanation)
    elif lpa.status == "missing_jd":
        lpa_score = 55.0
        gaps.append(lpa.explanation)
    elif lpa.status == "below_target" and role.accept_below_target:
        lpa_score = 60.0
        gaps.append(lpa.explanation)
    elif lpa.status == "below_target":
        lpa_score = 15.0
        gaps.append(lpa.explanation)
    elif lpa.status == "above_target":
        lpa_score = 70.0
        strengths.append(lpa.explanation)
    else:
        lpa_score = 50.0
    breakdown["lpa"] = lpa_score

    overall = (
        keyword_score * 0.30
        + skill_score * 0.30
        + pref_score * 0.10
        + location_score * 0.15
        + lpa_score * 0.15
    )

    if lpa.status == "below_target" and not role.accept_below_target:
        eligibility = "not_eligible"
    elif loc_ok is False and keyword_hits == 0:
        eligibility = "potentially_eligible"
    elif overall >= 55:
        eligibility = "eligible"
    elif overall >= 35:
        eligibility = "potentially_eligible"
    else:
        eligibility = "not_eligible"

    explanation = (
        f"Best aligned with {role.name} (score {overall:.0f}/100). "
        f"LPA: {lpa.status}. Resume variant: {role.slug}."
    )
    return RoleMatchResult(
        role=role,
        score=round(overall, 1),
        eligibility_status=eligibility,
        strengths=strengths[:12],
        gaps=gaps[:12],
        explanation=explanation,
        score_breakdown={k: round(v, 1) if isinstance(v, float) else v for k, v in breakdown.items()},
        lpa_status=lpa.status,
        lpa_explanation=lpa.explanation,
    )


def pick_best_role(
    roles: list[RoleProfile], job: dict[str, Any]
) -> Optional[RoleMatchResult]:
    enabled = [r for r in roles if r.is_enabled]
    if not enabled:
        return None
    scored = [score_role_against_job(role, job) for role in enabled]
    scored.sort(key=lambda r: (-r.score, r.role.priority))
    return scored[0]
