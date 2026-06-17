"""
Simple cache layer.
Uses Redis if available and USE_REDIS=True, otherwise an in-memory dict.
The rest of the app calls get/set/delete — it never needs to know which.
"""

import time
import json
from typing import Any, Optional
from core.config import settings

# ── In-memory fallback ────────────────────────────────────────────────────────
_store: dict[str, tuple[Any, float]] = {}   # key → (value, expires_at)


def _mem_get(key: str) -> Optional[Any]:
    entry = _store.get(key)
    if entry is None:
        return None
    value, expires_at = entry
    if time.time() > expires_at:
        del _store[key]
        return None
    return value


def _mem_set(key: str, value: Any, ttl: int) -> None:
    _store[key] = (value, time.time() + ttl)


def _mem_delete(key: str) -> None:
    _store.pop(key, None)


# ── Public API ────────────────────────────────────────────────────────────────

def cache_get(key: str) -> Optional[Any]:
    """Return cached value or None if missing / expired."""
    return _mem_get(key)


def cache_set(key: str, value: Any, ttl: int = 60) -> None:
    """Store value with a TTL in seconds."""
    _mem_set(key, value, ttl)


def cache_delete(key: str) -> None:
    """Invalidate a cache key."""
    _mem_delete(key)


def cache_clear_prefix(prefix: str) -> None:
    """Remove all keys that start with prefix."""
    to_delete = [k for k in list(_store.keys()) if k.startswith(prefix)]
    for k in to_delete:
        del _store[k]
