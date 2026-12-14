"""AI-assisted / heuristic extraction of structured fields from job text."""

from __future__ import annotations

import re
from typing import Any

from app.utils.lpa import extract_lpa_from_text

SKILL_LEXICON = [
    "python",
    "sql",
    "excel",
    "power bi",
    "tableau",
    "fastapi",
    "django",
    "flask",
    "react",
    "typescript",
    "javascript",
    "pandas",
    "numpy",
    "spark",
    "airflow",
    "dbt",
    "snowflake",
    "aws",
    "azure",
    "gcp",
    "docker",
    "kubernetes",
    "git",
    "machine learning",
    "llm",
    "nlp",
    "java",
    "scala",
    "go",
    "rust",
    "c++",
    "r ",
    "looker",
    "figma",
    "jira",
    "confluence",
    "stakeholder",
    "agile",
    "scrum",
]

def extract_job_fields(job: dict[str, Any]) -> dict[str, Any]:
    """Heuristic extraction — works offline; optional AI can enrich later."""
    from app.utils.experience_gate import parse_experience_years

    title = str(job.get("job_title") or "")
    location = str(job.get("location") or "")
    description = str(job.get("description_text") or "")
    blob = f"{title}\n{location}\n{description}".lower()

    skills = [s.strip() for s in SKILL_LEXICON if s in blob]
    # de-dupe preserving order
    seen: set[str] = set()
    skills_out = []
    for s in skills:
        key = s.strip()
        if key and key not in seen:
            seen.add(key)
            skills_out.append(key.title() if len(key) > 2 else key.upper())

    exp_min = job.get("experience_min")
    exp_max = job.get("experience_max")
    parsed_min, parsed_max = parse_experience_years(title, description)
    if exp_min is None:
        exp_min = parsed_min
    if exp_max is None:
        exp_max = parsed_max

    lpa = None
    try:
        lpa = extract_lpa_from_text(f"{title}\n{description}")
    except Exception:  # noqa: BLE001
        lpa = None

    remote = "remote" in blob or "work from home" in blob or "wfh" in blob
    hybrid = "hybrid" in blob
    work_mode = (
        "remote"
        if remote and not hybrid
        else "hybrid"
        if hybrid
        else job.get("work_mode") or "unknown"
    )

    return {
        "job_title": title.strip(),
        "location": location.strip(),
        "skills": skills_out[:25],
        "experience_min": exp_min,
        "experience_max": exp_max,
        "work_mode": work_mode,
        "lpa_min": lpa.min_lpa if lpa else job.get("lpa_min"),
        "lpa_max": lpa.max_lpa if lpa else job.get("lpa_max"),
        "salary_raw": lpa.raw_match if lpa else None,
        "extractor": "heuristic_v1",
    }
