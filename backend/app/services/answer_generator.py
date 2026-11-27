"""AI-assisted answer generation with RAG fallback.

Uses OpenAI when OPENAI_API_KEY / ai_provider=openai is configured.
Otherwise returns RAG extractive suggestions (never fabricates credentials).
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.services import rag_memory


SYSTEM = (
    "You write truthful job-application answers using ONLY the provided candidate context. "
    "Never invent employers, degrees, metrics, or skills. If context is insufficient, "
    "say NEEDS_USER and ask a short clarifying question. Keep answers concise."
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

    # High-confidence memory hit — skip LLM
    if base.matched_memory_id and base.confidence >= 0.9 and base.answer:
        return {
            "answer": base.answer,
            "confidence": base.confidence,
            "needs_manual": False,
            "sources": base.sources,
            "matched_memory_id": base.matched_memory_id,
            "generator": "memory",
        }

    context_bits = []
    for s in base.sources[:4]:
        context_bits.append(f"[{s.get('source')}] {s.get('title')}: {s.get('snippet', '')}")
    if not context_bits and base.answer:
        context_bits.append(base.answer)
    context = "\n".join(context_bits)[:6000]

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
                                f"Job context:\n{job_context[:2000]}\n\n"
                                f"Candidate context:\n{context}\n\n"
                                f"Application question:\n{question}\n\n"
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
        if needs and ":" in content:
            answer = ""
        return {
            "answer": answer or base.answer,
            "confidence": 0.35 if needs else 0.8,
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
