"""Prefer boards.greenhouse.io job URLs — company careers ?gh_jid= pages often show empty filters."""

from __future__ import annotations

import re
from typing import Optional
from urllib.parse import parse_qs, urlparse


_GH_JOB = re.compile(
    r"(?:job-)?boards(?:-api)?\.greenhouse\.io/([^/]+)/jobs/(\d+)",
    re.I,
)
_GH_EMBED = re.compile(
    r"job-boards\.greenhouse\.io/embed/job_app\?[^#]*for=([^&]+).*token=(\d+)",
    re.I,
)
_GH_JID = re.compile(r"(?:gh_jid|jobId|token)=(\d+)", re.I)


def greenhouse_board_job_url(board: str, job_id: str | int) -> str:
    """
    Use Greenhouse embed job_app — many company careers pages (?gh_jid=) redirect to an
    empty filtered listing UI. Embed opens the real application form.
    """
    token = (board or "").strip().strip("/").lower()
    jid = str(job_id).strip()
    return f"https://job-boards.greenhouse.io/embed/job_app?for={token}&token={jid}"


def prefer_greenhouse_job_url(
    *,
    absolute_url: str = "",
    board: str = "",
    job_id: str | int | None = None,
) -> str:
    """
    Return a stable Greenhouse job URL when we know board + id.
    Company marketing pages like syndigo.com/open-positions?gh_jid=… often 200
    with an empty filtered careers UI — Playwright/Open listing then looks broken.
    """
    raw = (absolute_url or "").strip()
    board_token = (board or "").strip().lower()
    jid = str(job_id).strip() if job_id is not None else ""

    m = _GH_JOB.search(raw)
    if m:
        return greenhouse_board_job_url(m.group(1), m.group(2))
    m_emb = _GH_EMBED.search(raw.replace("&amp;", "&"))
    if m_emb:
        return greenhouse_board_job_url(m_emb.group(1), m_emb.group(2))

    if not jid:
        m2 = _GH_JID.search(raw)
        if m2:
            jid = m2.group(1)

    if board_token and jid:
        return greenhouse_board_job_url(board_token, jid)

    if jid and raw:
        # Try path token from known host patterns
        host = urlparse(raw).netloc.lower()
        if "greenhouse.io" in host:
            parts = [p for p in urlparse(raw).path.split("/") if p]
            if len(parts) >= 1:
                return greenhouse_board_job_url(parts[0], jid)

    return raw


def extract_greenhouse_ids(url: str) -> tuple[Optional[str], Optional[str]]:
    """Return (board, job_id) if parseable."""
    raw = (url or "").replace("&amp;", "&")
    m = _GH_JOB.search(raw)
    if m:
        return m.group(1).lower(), m.group(2)
    m_emb = _GH_EMBED.search(raw)
    if m_emb:
        return m_emb.group(1).lower(), m_emb.group(2)
    # query for= + token=
    try:
        from urllib.parse import parse_qs, urlparse

        q = parse_qs(urlparse(raw).query)
        if q.get("for") and (q.get("token") or q.get("gh_jid")):
            return q["for"][0].lower(), (q.get("token") or q.get("gh_jid"))[0]
    except Exception:  # noqa: BLE001
        pass
    m2 = _GH_JID.search(raw)
    if m2:
        return None, m2.group(1)
    return None, None
