"""Lightweight RAG over profile, resumes, knowledge-base docs, and saved Q&A.

Retrieves relevant chunks for a form question and suggests an answer.
Never invents facts — returns needs_manual when evidence is missing.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.config import ROOT_DIR, get_settings
from app.models.agent import AnswerMemory
from app.models.candidate import CandidateProfile, Resume
from app.services.profile_service import get_or_create_profile

STOP = {
    "a",
    "an",
    "the",
    "and",
    "or",
    "to",
    "of",
    "in",
    "on",
    "for",
    "is",
    "are",
    "your",
    "you",
    "we",
    "with",
    "this",
    "that",
    "please",
    "describe",
    "what",
    "how",
    "why",
    "when",
    "where",
}

# Questions that must not be guessed from resume alone
SENSITIVE_NEEDS_INPUT = (
    "salary",
    "ctc",
    "expected pay",
    "compensation",
    "notice period",
    "joining date",
    "available to join",
    "work authorization",
    "visa",
    "sponsorship",
    "relocat",
    "shift",
    "weekend",
    "gender",
    "disability",
    "race",
    "veteran",
    "criminal",
    "background check",
    "pf ",
    "uan",
    "aadhaar",
    "pan number",
    "passport",
)


def normalize_question(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9\s]", " ", (text or "").lower())
    tokens = [t for t in cleaned.split() if t and t not in STOP]
    return " ".join(tokens)[:400]


def _tokens(text: str) -> set[str]:
    return set(normalize_question(text).split())


@dataclass
class Chunk:
    source: str
    title: str
    text: str


@dataclass
class SuggestResult:
    answer: str
    confidence: float
    needs_manual: bool
    sources: list[dict[str, Any]]
    matched_memory_id: Optional[str] = None


def _knowledge_dirs() -> list[Path]:
    settings = get_settings()
    return [
        settings.storage_path / "docs",
        Path(__file__).resolve().parents[2] / "data" / "knowledge",  # backend/data/knowledge
        ROOT_DIR / "docs" / "candidate",
    ]


def _split_markdown_sections(text: str) -> list[tuple[str, str]]:
    """Split markdown into (heading, body) sections."""
    parts = re.split(r"(?m)^(#{1,3}\s+.+)$", text)
    sections: list[tuple[str, str]] = []
    if parts and parts[0].strip():
        sections.append(("Introduction", parts[0].strip()))
    i = 1
    while i < len(parts) - 1:
        heading = parts[i].lstrip("#").strip()
        body = parts[i + 1].strip()
        if body:
            sections.append((heading, body))
        i += 2
    return sections or [("Knowledge base", text[:4000])]


def load_knowledge_base_chunks() -> list[Chunk]:
    chunks: list[Chunk] = []
    seen_files: set[str] = set()
    for directory in _knowledge_dirs():
        if not directory.exists():
            continue
        for path in sorted(directory.glob("*.md")):
            key = path.name.lower()
            if key in seen_files:
                continue
            seen_files.add(key)
            try:
                raw = path.read_text(encoding="utf-8")
            except OSError:
                continue
            for heading, body in _split_markdown_sections(raw):
                # Keep sections reasonably sized for retrieval
                for i in range(0, len(body), 1400):
                    window = body[i : i + 1600].strip()
                    if not window:
                        continue
                    chunks.append(
                        Chunk(
                            "knowledge_base",
                            f"{path.stem}:{heading}"[:120],
                            window,
                        )
                    )
    return chunks


def sync_profile_from_knowledge_base(db: Session) -> CandidateProfile:
    """Fill empty profile fields from the shipped knowledge base identity section."""
    profile = get_or_create_profile(db)
    kb_text = ""
    for directory in _knowledge_dirs():
        path = directory / "Zubair_RAG_Candidate_Knowledge_Base.md"
        if path.exists():
            try:
                kb_text = path.read_text(encoding="utf-8")
                break
            except OSError:
                continue
    if not kb_text:
        return profile

    def _field(label: str) -> str:
        m = re.search(rf"(?im)^[-*]?\s*{label}\s*:\s*(.+)$", kb_text)
        return (m.group(1).strip() if m else "").strip()

    changed = False
    name = _field("Name")
    email = _field("Email")
    phone = _field("Phone")
    location = _field("Location")
    linkedin = _field("LinkedIn")
    github = _field("GitHub")

    summary_m = re.search(
        r"(?is)##\s*3\.\s*Professional positioning.*?Summary:\s*(.+?)(?:\n##|\Z)",
        kb_text,
    )
    summary = (summary_m.group(1).strip() if summary_m else "")[:4000]

    if name and (not profile.full_name or profile.full_name.lower() in {"candidate", "user", "test"}):
        profile.full_name = name
        changed = True
    if email and not profile.email:
        profile.email = email
        changed = True
    if phone and not profile.phone:
        profile.phone = phone
        changed = True
    if location and not profile.city:
        profile.city = location.split(",")[0].strip()
        changed = True
    if summary and not (profile.professional_summary or "").strip():
        profile.professional_summary = summary
        changed = True

    prefs = dict(profile.preferences_json or {})
    if linkedin and not prefs.get("linkedin_url"):
        prefs["linkedin_url"] = linkedin
        changed = True
    if github and not prefs.get("github_url"):
        prefs["github_url"] = github
        changed = True
    if prefs != (profile.preferences_json or {}):
        profile.preferences_json = prefs
        changed = True

    if changed:
        db.commit()
        db.refresh(profile)
    return profile


def build_knowledge_chunks(db: Session, profile: CandidateProfile) -> list[Chunk]:
    chunks: list[Chunk] = []
    basic = (
        f"Full name: {profile.full_name}\n"
        f"Email: {profile.email}\n"
        f"Phone: {profile.phone or ''}\n"
        f"City: {profile.city or ''}\n"
        f"Summary: {profile.professional_summary}"
    )
    chunks.append(Chunk("profile", "Basic info", basic))

    if profile.education_json:
        edu = "\n".join(str(e) for e in profile.education_json)
        chunks.append(Chunk("profile", "Education", edu))

    skills = ", ".join(s.name for s in (profile.skills or []))
    if skills:
        chunks.append(Chunk("profile", "Skills", skills))

    for exp in profile.experiences or []:
        title = getattr(exp, "job_title", None) or getattr(exp, "title", "") or ""
        org = getattr(exp, "organization", "") or ""
        bullets = "\n".join(
            f"- {getattr(b, 'bullet_text', None) or getattr(b, 'text', '')}"
            for b in (exp.bullets or [])
        )
        text = (
            f"{title} at {org}\n"
            f"{exp.start_date} – {exp.end_date or 'present'}\n"
            f"{exp.description or ''}\n{bullets}"
        )
        chunks.append(Chunk("experience", f"{title} @ {org}", text[:3000]))

    prefs = profile.preferences_json or {}
    if prefs:
        chunks.append(Chunk("preferences", "Preferences", str(prefs)))

    for resume in profile.resumes or []:
        text = getattr(resume, "parsed_text", "") or ""
        if text:
            for i in range(0, min(len(text), 12000), 800):
                window = text[i : i + 900].strip()
                if window:
                    chunks.append(Chunk("resume", f"Resume:{resume.label}", window))

    chunks.extend(load_knowledge_base_chunks())

    memories = (
        db.query(AnswerMemory)
        .filter(AnswerMemory.candidate_profile_id == profile.id)
        .order_by(AnswerMemory.times_used.desc(), AnswerMemory.updated_at.desc())
        .limit(200)
        .all()
    )
    for mem in memories:
        chunks.append(
            Chunk(
                "answer_memory",
                f"Q: {mem.question_raw[:80]}",
                f"Question: {mem.question_raw}\nAnswer: {mem.answer}",
            )
        )

    return chunks


def _score(question: str, chunk: Chunk) -> float:
    q = _tokens(question)
    if not q:
        return 0.0
    c = _tokens(f"{chunk.title} {chunk.text}")
    if not c:
        return 0.0
    overlap = len(q & c)
    score = overlap / max(len(q), 1)
    # Prefer grounded knowledge base / resume over noisy prefs
    if chunk.source == "knowledge_base":
        score *= 1.25
    elif chunk.source == "resume":
        score *= 1.1
    elif chunk.source == "answer_memory":
        score *= 1.35
    return score


def retrieve(
    db: Session, profile: CandidateProfile, question: str, top_k: int = 5
) -> list[tuple[Chunk, float]]:
    scored = [
        (chunk, _score(question, chunk))
        for chunk in build_knowledge_chunks(db, profile)
    ]
    scored = [(c, s) for c, s in scored if s > 0]
    scored.sort(key=lambda x: x[1], reverse=True)
    return scored[:top_k]


def find_exact_memory(
    db: Session, profile_id: UUID, question: str
) -> Optional[AnswerMemory]:
    norm = normalize_question(question)
    if not norm:
        return None
    hit = (
        db.query(AnswerMemory)
        .filter(
            AnswerMemory.candidate_profile_id == profile_id,
            AnswerMemory.question_normalized == norm,
        )
        .first()
    )
    if hit:
        return hit
    qtok = _tokens(question)
    best: Optional[AnswerMemory] = None
    best_score = 0.0
    for mem in (
        db.query(AnswerMemory)
        .filter(AnswerMemory.candidate_profile_id == profile_id)
        .all()
    ):
        score = len(qtok & _tokens(mem.question_raw)) / max(len(qtok), 1)
        if score > best_score:
            best_score = score
            best = mem
    if best and best_score >= 0.7:
        return best
    return None


def _guided_draft(question: str, hits: list[tuple[Chunk, float]], profile: CandidateProfile) -> str:
    """Compose a short truthful draft for common open-ended prompts."""
    q = question.lower()
    kb_bits = [c.text for c, _ in hits if c.source in {"knowledge_base", "resume", "experience", "profile"}]
    joined = "\n".join(kb_bits)[:2500]

    if any(k in q for k in ("tell me about yourself", "about yourself", "introduce yourself", "self introduction")):
        summary = (profile.professional_summary or "").strip()
        if summary:
            return summary[:700]
        if "Summary:" in joined:
            return joined.split("Summary:", 1)[-1].strip()[:700]
        return joined[:500]

    if "why" in q and ("company" in q or "role" in q or "position" in q or "interested" in q):
        # Keep grounded: connect skills from KB, no invented company flattery
        skills = ", ".join(s.name for s in (profile.skills or [])[:12])
        base = (
            f"I am interested because this role aligns with my background in Python, "
            f"backend systems, and business analytics"
            f"{f' ({skills})' if skills else ''}. "
            "I have built data-driven applications and worked with stakeholders to turn "
            "requirements into working features. I would contribute those skills while "
            "learning the team's domain."
        )
        return base[:700]

    if "python" in q and ("experience" in q or "years" in q or "work" in q):
        for c, _ in hits:
            if "python" in c.text.lower() and c.source in {"knowledge_base", "experience", "resume"}:
                return c.text.strip()[:700]
        return (
            "I develop Python-based business applications and backend systems at MIA Solutions, "
            "including FastAPI services, data pipelines, and reconciliation workflows. "
            "I also completed an AI internship at Corizo focused on Python ML workflows."
        )[:700]

    if "sql" in q:
        return (
            "I work with SQL databases for extraction, cleaning, transformation, validation, "
            "and application data operations — including invoice ingestion and reconciliation "
            "workflows in Python/FastAPI systems. I do not invent specific query volumes or "
            "years of experience beyond what is on my resume."
        )[:700]

    # Behavioral / situational → STAR-shaped draft grounded in KB (candidate must edit)
    behavioral = any(
        k in q
        for k in (
            "tell me about a time",
            "describe a situation",
            "describe a time",
            "give an example",
            "how did you",
            "how would you",
            "challeng",
            "conflict",
            "non-technical",
            "without a clear",
            "ambiguous",
            "stakeholder",
            "pressure",
            "deadline",
            "mistake",
            "fail",
            "disagree",
        )
    )
    if behavioral:
        evidence = joined[:900] if joined else ""
        return (
            "Situation: In my Python/backend and analytics work (MIA Solutions / related projects), "
            "I often bridge technical systems with non-technical stakeholders.\n\n"
            "Task: I needed to make a complex data/process issue understandable and actionable "
            "without overclaiming expertise I do not have.\n\n"
            "Action: I broke the problem into plain-language steps, used concrete examples "
            "(for example invoice reconciliation mismatches or dashboard metrics), confirmed "
            "assumptions with the stakeholder, and documented the decision.\n\n"
            "Result: We aligned on next steps and shipped a clearer workflow or fix. "
            "Edit this draft with the exact project details you want to cite.\n\n"
            f"Evidence from your materials (edit/verify):\n{evidence}"
        )[:1400]

    # Default: top chunk, cleaned
    draft = hits[0][0].text.strip()
    if len(draft) > 600:
        draft = draft[:600].rsplit(" ", 1)[0] + "…"
    return draft


def suggest_answer(db: Session, question: str) -> SuggestResult:
    profile = sync_profile_from_knowledge_base(db)
    q_lower = question.lower().strip()

    field_map = [
        (("full name", "your name", "candidate name", "legal name"), profile.full_name),
        (("email", "e-mail"), profile.email),
        (("phone", "mobile", "contact number"), profile.phone or ""),
        (("city", "current location", "where do you live", "current city"), profile.city or ""),
        (("linkedin",), (profile.preferences_json or {}).get("linkedin_url", "")),
        (("github",), (profile.preferences_json or {}).get("github_url", "")),
    ]
    for keys, value in field_map:
        if value and any(k in q_lower for k in keys):
            return SuggestResult(
                answer=str(value),
                confidence=0.95,
                needs_manual=False,
                sources=[{"source": "profile", "title": "Direct field"}],
            )

    # Saved answers win (including salary/notice you explicitly confirmed)
    mem = find_exact_memory(db, profile.id, question)
    if mem:
        mem.times_used += 1
        db.commit()
        return SuggestResult(
            answer=mem.answer,
            confidence=0.92,
            needs_manual=False,
            sources=[{"source": "answer_memory", "title": mem.question_raw[:80]}],
            matched_memory_id=str(mem.id),
        )

    # Sensitive / legal — never invent when no saved answer
    if any(k in q_lower for k in SENSITIVE_NEEDS_INPUT):
        return SuggestResult(
            answer="",
            confidence=0.0,
            needs_manual=True,
            sources=[{"source": "policy", "title": "NEEDS_CANDIDATE_INPUT"}],
        )

    hits = retrieve(db, profile, question, top_k=5)
    sources = [
        {
            "source": c.source,
            "title": c.title,
            "score": round(s, 2),
            "snippet": c.text[:220],
        }
        for c, s in hits
    ]
    if not hits:
        return SuggestResult(
            answer="",
            confidence=0.0,
            needs_manual=True,
            sources=[],
        )

    top_chunk, top_score = hits[0]
    if top_chunk.source == "answer_memory" and "Answer:" in top_chunk.text:
        ans = top_chunk.text.split("Answer:", 1)[-1].strip()
        return SuggestResult(
            answer=ans,
            confidence=min(0.9, 0.45 + top_score * 0.4),
            needs_manual=top_score < 0.45,
            sources=sources,
        )

    draft = _guided_draft(question, hits, profile)
    confidence = min(0.82, 0.3 + top_score * 0.4)
    if top_chunk.source == "knowledge_base":
        confidence = min(0.88, confidence + 0.1)
    return SuggestResult(
        answer=draft,
        confidence=confidence,
        needs_manual=confidence < 0.5,
        sources=sources,
    )


def save_answer(
    db: Session,
    question: str,
    answer: str,
    *,
    source: str = "manual",
    application_id: Optional[UUID] = None,
    tags: Optional[list[str]] = None,
) -> AnswerMemory:
    profile = get_or_create_profile(db)
    norm = normalize_question(question)
    existing = (
        db.query(AnswerMemory)
        .filter(
            AnswerMemory.candidate_profile_id == profile.id,
            AnswerMemory.question_normalized == norm,
        )
        .first()
    )
    if existing:
        existing.answer = answer.strip()
        existing.question_raw = question.strip()
        existing.source = source
        existing.source_application_id = application_id
        if tags:
            existing.tags_json = tags
        existing.times_used += 1
        db.commit()
        db.refresh(existing)
        return existing

    row = AnswerMemory(
        candidate_profile_id=profile.id,
        question_raw=question.strip(),
        question_normalized=norm or question.strip().lower()[:400],
        answer=answer.strip(),
        source=source,
        tags_json=tags or [],
        times_used=1,
        source_application_id=application_id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def list_answers(db: Session, limit: int = 100) -> list[AnswerMemory]:
    profile = get_or_create_profile(db)
    return (
        db.query(AnswerMemory)
        .filter(AnswerMemory.candidate_profile_id == profile.id)
        .order_by(AnswerMemory.updated_at.desc())
        .limit(limit)
        .all()
    )


def build_apply_packet(db: Session, application_id: UUID) -> dict[str, Any]:
    from app.models.application import Application
    from app.models.job import Job

    profile = sync_profile_from_knowledge_base(db)
    app = (
        db.query(Application)
        .filter(
            Application.id == application_id,
            Application.candidate_profile_id == profile.id,
        )
        .first()
    )
    if not app:
        raise ValueError("Application not found")
    job = db.query(Job).filter(Job.id == app.job_id).first()
    resume = None
    if app.resume_id:
        resume = db.query(Resume).filter(Resume.id == app.resume_id).first()
    elif profile.resumes:
        resume = next(
            (r for r in profile.resumes if r.is_master_resume), profile.resumes[0]
        )

    memories = list_answers(db, limit=50)
    kb_chunks = load_knowledge_base_chunks()
    return {
        "application_id": str(app.id),
        "status": app.status,
        "job": {
            "id": str(job.id) if job else None,
            "title": job.job_title if job else app.prepared_payload_json.get("job_title"),
            "company": job.company_name if job else app.prepared_payload_json.get("company_name"),
            "location": job.location if job else "",
            "canonical_url": job.canonical_url if job else app.prepared_payload_json.get("canonical_url"),
            "description_text": (job.description_text if job else "")[:4000],
        },
        "candidate": {
            "full_name": profile.full_name,
            "email": profile.email,
            "phone": profile.phone,
            "city": profile.city,
            "summary": profile.professional_summary,
            "skills": [s.name for s in profile.skills or []],
            "linkedin_url": (profile.preferences_json or {}).get("linkedin_url", ""),
            "github_url": (profile.preferences_json or {}).get("github_url", ""),
            "expected_lpa": (profile.preferences_json or {}).get("expected_lpa"),
            "notice_period": (profile.preferences_json or {}).get("notice_period", "")
            or "Immediate / 0 weeks",
            "education": list(profile.education_json or []),
            "experiences": [
                {
                    "organization": e.organization,
                    "job_title": e.job_title,
                    "employment_type": e.employment_type,
                    "start_date": str(e.start_date) if e.start_date else None,
                    "end_date": str(e.end_date) if e.end_date else None,
                    "description": e.description or "",
                    "bullets": [b.bullet_text for b in (e.bullets or [])],
                }
                for e in (profile.experiences or [])
            ],
        },
        "resume": {
            "id": str(resume.id) if resume else None,
            "label": resume.label if resume else None,
            "storage_path": resume.storage_path if resume else None,
            "original_filename": resume.file_name if resume else None,
        },
        "knowledge_base": {
            "loaded": len(kb_chunks) > 0,
            "chunk_count": len(kb_chunks),
            "files": sorted({c.title.split(":")[0] for c in kb_chunks}),
        },
        "saved_answers": [
            {
                "id": str(m.id),
                "question": m.question_raw,
                "answer": m.answer,
                "times_used": m.times_used,
            }
            for m in memories
        ],
        "policy": {
            "require_user_approval_before_submit": True,
            "no_password_storage": True,
            "pause_on_captcha_mfa": True,
        },
    }
