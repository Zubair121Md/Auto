"""Lightweight RAG over profile, resumes, and saved Q&A (no embeddings required).

Retrieves relevant chunks for a form question and suggests an answer.
Manual answers are stored in AnswerMemory for reuse.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Optional
from uuid import UUID

from sqlalchemy.orm import Session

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
        bullets = "\n".join(f"- {b.text}" for b in (exp.bullets or []))
        text = (
            f"{exp.title} at {exp.organization}\n"
            f"{exp.start_date} – {exp.end_date or 'present'}\n"
            f"{exp.description or ''}\n{bullets}"
        )
        chunks.append(Chunk("experience", f"{exp.title} @ {exp.organization}", text[:3000]))

    prefs = profile.preferences_json or {}
    if prefs:
        chunks.append(Chunk("preferences", "Preferences", str(prefs)))

    for resume in profile.resumes or []:
        text = getattr(resume, "parsed_text", "") or ""
        if text:
            for i in range(0, min(len(text), 12000), 800):
                window = text[i : i + 900].strip()
                if window:
                    chunks.append(
                        Chunk("resume", f"Resume:{resume.label}", window)
                    )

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
    return overlap / max(len(q), 1)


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
    # exact normalized match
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
    # fuzzy: high token overlap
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


def suggest_answer(db: Session, question: str) -> SuggestResult:
    profile = get_or_create_profile(db)
    q_lower = question.lower().strip()

    # Direct profile field shortcuts
    field_map = [
        (("full name", "your name", "candidate name"), profile.full_name),
        (("email", "e-mail"), profile.email),
        (("phone", "mobile", "contact number"), profile.phone or ""),
        (("city", "current location", "where do you live"), profile.city or ""),
    ]
    for keys, value in field_map:
        if value and any(k in q_lower for k in keys):
            return SuggestResult(
                answer=value,
                confidence=0.95,
                needs_manual=False,
                sources=[{"source": "profile", "title": "Direct field"}],
            )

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

    hits = retrieve(db, profile, question, top_k=4)
    sources = [
        {"source": c.source, "title": c.title, "score": round(s, 2), "snippet": c.text[:220]}
        for c, s in hits
    ]
    if not hits:
        return SuggestResult(
            answer="",
            confidence=0.0,
            needs_manual=True,
            sources=[],
        )

    # Compose a short suggested answer from top chunks (extractive)
    top_chunk, top_score = hits[0]
    if top_chunk.source == "answer_memory" and "Answer:" in top_chunk.text:
        ans = top_chunk.text.split("Answer:", 1)[-1].strip()
        return SuggestResult(
            answer=ans,
            confidence=min(0.85, 0.4 + top_score * 0.4),
            needs_manual=top_score < 0.5,
            sources=sources,
        )

    # For open-ended questions, offer summary from profile/resume as draft
    draft = top_chunk.text.strip()
    if len(draft) > 600:
        draft = draft[:600].rsplit(" ", 1)[0] + "…"
    confidence = min(0.75, 0.25 + top_score * 0.35)
    return SuggestResult(
        answer=draft,
        confidence=confidence,
        needs_manual=confidence < 0.55,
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

    profile = get_or_create_profile(db)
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
            "notice_period": (profile.preferences_json or {}).get("notice_period", ""),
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
