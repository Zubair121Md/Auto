"""Load and sync the curated employer career-page catalog (500+ boards)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.employer import EmployerBoard

DATA_PATH = Path(__file__).resolve().parent.parent / "data" / "employer_boards.json"


def load_seed() -> list[dict[str, Any]]:
    if not DATA_PATH.exists():
        return []
    return json.loads(DATA_PATH.read_text(encoding="utf-8"))


def sync_employer_catalog(db: Session) -> dict[str, int]:
    seed = load_seed()
    existing = {
        (e.ats_type, e.board_token): e for e in db.query(EmployerBoard).all()
    }
    created = 0
    updated = 0
    for item in seed:
        ats = str(item.get("ats_type") or "").strip().lower()
        token = str(item.get("board_token") or "").strip()
        if not ats or not token:
            continue
        key = (ats, token)
        row = existing.get(key)
        if row:
            row.company_name = item.get("company_name") or row.company_name
            row.career_url = item.get("career_url") or row.career_url
            row.region_hint = item.get("region_hint") or row.region_hint
            if "enabled" in item:
                row.enabled = bool(item["enabled"])
            updated += 1
        else:
            db.add(
                EmployerBoard(
                    company_name=item.get("company_name") or token,
                    ats_type=ats,
                    board_token=token,
                    career_url=item.get("career_url"),
                    region_hint=item.get("region_hint") or "global",
                    enabled=bool(item.get("enabled", True)),
                    crawl_priority=100 if (item.get("region_hint") or "") == "india" else 200,
                )
            )
            created += 1
    db.commit()
    total = db.query(EmployerBoard).count()
    enabled = db.query(EmployerBoard).filter(EmployerBoard.enabled.is_(True)).count()
    return {"created": created, "updated": updated, "total": total, "enabled": enabled}


def list_employers(
    db: Session,
    *,
    ats_type: Optional[str] = None,
    region: Optional[str] = None,
    enabled: Optional[bool] = None,
    limit: int = 100,
    offset: int = 0,
) -> list[EmployerBoard]:
    q = db.query(EmployerBoard)
    if ats_type:
        q = q.filter(EmployerBoard.ats_type == ats_type)
    if region:
        q = q.filter(EmployerBoard.region_hint.ilike(f"%{region}%"))
    if enabled is not None:
        q = q.filter(EmployerBoard.enabled.is_(enabled))
    return (
        q.order_by(EmployerBoard.crawl_priority.asc(), EmployerBoard.company_name.asc())
        .offset(offset)
        .limit(limit)
        .all()
    )


def employer_stats(db: Session) -> dict[str, Any]:
    total = db.query(EmployerBoard).count()
    if total == 0:
        sync_employer_catalog(db)
        total = db.query(EmployerBoard).count()
    enabled = db.query(EmployerBoard).filter(EmployerBoard.enabled.is_(True)).count()
    by_ats: dict[str, int] = {}
    for row in db.query(EmployerBoard.ats_type, EmployerBoard.id).all():
        by_ats[row[0]] = by_ats.get(row[0], 0) + 1
    ok = db.query(EmployerBoard).filter(EmployerBoard.last_status == "ok").count()
    errors = db.query(EmployerBoard).filter(EmployerBoard.last_status == "error").count()
    return {
        "total": total,
        "enabled": enabled,
        "by_ats": by_ats,
        "last_ok": ok,
        "last_error": errors,
    }
