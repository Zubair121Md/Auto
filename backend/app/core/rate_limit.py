"""Polite outbound pacing for permitted APIs.

This is NOT anti-bot evasion. It spaces requests so we respect rate limits
and avoid hammering public endpoints. We do not bypass CAPTCHA, MFA, or
detection systems.
"""

from __future__ import annotations

import asyncio
import time
from collections import defaultdict
from threading import Lock


class PolitePacer:
    def __init__(self) -> None:
        self._lock = Lock()
        self._last_call: dict[str, float] = defaultdict(float)

    def wait_sync(self, source: str, min_interval_seconds: float) -> float:
        """Block until `min_interval_seconds` have passed since last call for source."""
        with self._lock:
            now = time.monotonic()
            elapsed = now - self._last_call[source]
            delay = max(0.0, min_interval_seconds - elapsed)
            self._last_call[source] = now + delay
        if delay > 0:
            time.sleep(delay)
        return delay

    async def wait(self, source: str, min_interval_seconds: float) -> float:
        with self._lock:
            now = time.monotonic()
            elapsed = now - self._last_call[source]
            delay = max(0.0, min_interval_seconds - elapsed)
            self._last_call[source] = now + delay
        if delay > 0:
            await asyncio.sleep(delay)
        return delay


pacer = PolitePacer()
