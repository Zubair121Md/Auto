"""AI-assisted answer generation with RAG fallback.

Uses OpenAI when OPENAI_API_KEY / ai_provider=openai is configured.
Otherwise returns RAG extractive suggestions grounded in the knowledge base.
Never fabricates credentials, salary, visa, or legal declarations.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.services import rag_memory


SYSTEM = (
    "You are a careful job application assistant for Zubair Md Ishaq. "
    "Use ONLY the provided candidate context (resume + knowledge base + saved answers). "
    "The job description is employer requirements, not evidence the candidate has those skills. "
    "Never invent employers, titles, dates, degrees, metrics, certifications, salary, "
    "notice period, visa/work authorization, relocation, or legal declarations. "
    "Distinguish employment, internship, research, and project experience. "
    "For behavioral / situational questions (tell me about a time, describe a situation, "
    "explain to non-technical, ambiguity, conflict, deadline), write a STAR answer "
    "(Situation, Task, Action, Result) using only verified experience — keep it natural, "
    "first person, 120–220 words, no keyword stuffing. "
    "If a fact is missing or ambiguous, reply exactly: NEEDS_USER: <what to ask>. "
    "Candidate must review before paste/submit."
)


async def generate_answer(
    db: Session,
    question: str,
    *,
    job_context: str = "",
) -> dict[str, Any]:
    base = rag_memory.suggest_answer(db, question)
    settings = get_settings()

    if settings.ai_provider != "openai" or not settings.openai_api_key:
        return {
            "answer": base.answer,
            "confidence": base.confidence,
            "needs_manual": base.needs_manual,
            "sources": base.sources,
            "matched_memory_id": base.matched_memory_id,
            "generator": "rag",
        }

    if base.matched_memory_id and base.confidence >= 0.9 and base.answer:
        return {
            "answer": base.answer,
            "confidence": base.confidence,
            "needs_manual": False,
            "sources": base.sources,
            "matched_memory_id": base.matched_memory_id,
            "generator": "memory",
        }

    # Already flagged as needs candidate input for sensitive topics
    if base.needs_manual and not base.answer and any(
        (s.get("title") == "NEEDS_CANDIDATE_INPUT") for s in (base.sources or [])
    ):
        return {
            "answer": "",
            "confidence": 0.0,
            "needs_manual": True,
            "sources": base.sources,
            "matched_memory_id": base.matched_memory_id,
            "generator": "policy",
        }

    context_bits = []
    for s in base.sources[:5]:
        context_bits.append(
            f"[{s.get('source')}] {s.get('title')}: {s.get('snippet', '')}"
        )
    if not context_bits and base.answer:
        context_bits.append(base.answer)
    # Always include a fresh KB pull for identity/positioning
    for chunk in rag_memory.load_knowledge_base_chunks()[:6]:
        if "identity" in chunk.title.lower() or "positioning" in chunk.title.lower() or "experience" in chunk.title.lower():
            context_bits.append(f"[knowledge_base] {chunk.title}: {chunk.text[:400]}")
    context = "\n".join(context_bits)[:7000]

    try:
        import httpx

        model = settings.openai_model or "gpt-4o-mini"
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {settings.openai_api_key}"},
                json={
                    "model": model,
                    "temperature": 0.2,
                    "messages": [
                        {"role": "system", "content": SYSTEM},
                        {
                            "role": "user",
                            "content": (
                                f"Job context:\n{(job_context or '')[:2000]}\n\n"
                                f"Candidate context:\n{context}\n\n"
                                f"Application question:\n{question}\n\n"
                                "If this is behavioral/situational, use STAR. "
                                "Write the answer only (or NEEDS_USER: ...)."
                            ),
                        },
                    ],
                },
            )
            resp.raise_for_status()
            content = (
                resp.json()
                .get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
                .strip()
            )
        needs = content.upper().startswith("NEEDS_USER") or not content
        answer = "" if needs else content
        return {
            "answer": answer or base.answer,
            "confidence": 0.35 if needs else 0.85,
            "needs_manual": needs,
            "sources": base.sources,
            "matched_memory_id": base.matched_memory_id,
            "generator": "openai",
            "raw": content[:500],
        }
    except Exception as exc:  # noqa: BLE001
        return {
            "answer": base.answer,
            "confidence": base.confidence,
            "needs_manual": base.needs_manual or True,
            "sources": base.sources,
            "matched_memory_id": base.matched_memory_id,
            "generator": "rag_fallback",
            "error": str(exc)[:200],
        }
