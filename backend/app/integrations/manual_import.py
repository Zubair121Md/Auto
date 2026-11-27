from __future__ import annotations

from typing import Any, Iterable

from app.integrations.base import JobSourceAdapter


class ManualImportAdapter(JobSourceAdapter):
    source_name = "manual_import"
    display_name = "Manual URL / paste"
    status = "Available"

    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        url = (search_criteria.get("url") or "").strip()
        title = (search_criteria.get("job_title") or "").strip()
        company = (search_criteria.get("company_name") or "").strip()
        location = (search_criteria.get("location") or "").strip()
        description = (search_criteria.get("description_text") or "").strip()

        if not description and not url:
            return []

        inferred_title = title
        if not inferred_title and description:
            first_line = description.splitlines()[0].strip()
            inferred_title = first_line[:120] or "Imported role"

        return [
            {
                "source_name": self.source_name,
                "source_job_id": url or None,
                "canonical_url": url or "about:blank",
                "company_name": company or "Unknown company",
                "job_title": inferred_title,
                "location": location or "Unknown",
                "description_text": description,
                "source_metadata": {"import_method": "manual"},
            }
        ]
