"""Extract text from uploaded resume files (PDF / DOCX / TXT)."""

from __future__ import annotations

from pathlib import Path


def extract_text(path: Path, file_type: str) -> str:
    suffix = file_type.lower().lstrip(".")
    if suffix == "txt":
        return path.read_text(encoding="utf-8", errors="ignore")
    if suffix == "docx":
        try:
            from docx import Document

            doc = Document(str(path))
            return "\n".join(p.text for p in doc.paragraphs if p.text.strip())
        except Exception as exc:  # noqa: BLE001
            return f"[DOCX parse limited: {exc}]"
    if suffix == "pdf":
        try:
            import fitz  # PyMuPDF

            parts: list[str] = []
            with fitz.open(str(path)) as pdf:
                for page in pdf:
                    parts.append(page.get_text())
            return "\n".join(parts).strip()
        except Exception as exc:  # noqa: BLE001
            return f"[PDF parse limited: {exc}]"
    return ""
