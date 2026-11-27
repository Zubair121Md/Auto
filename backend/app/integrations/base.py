from abc import ABC, abstractmethod
from typing import Any, Iterable


class JobSourceAdapter(ABC):
    source_name: str
    display_name: str
    status: str  # Available | Manual import | Requires configuration | Unavailable

    @abstractmethod
    async def search_jobs(self, search_criteria: dict[str, Any]) -> Iterable[dict]:
        """Return normalized job records from a permitted source."""
        raise NotImplementedError
