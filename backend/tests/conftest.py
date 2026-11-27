import os

# Keep tests free of background network jobs — must run before Settings is cached
os.environ["SCHEDULER_ENABLED"] = "false"
os.environ["SOURCE_REQUEST_GAP_SECONDS"] = "0"

from app.core.config import get_settings  # noqa: E402

get_settings.cache_clear()
