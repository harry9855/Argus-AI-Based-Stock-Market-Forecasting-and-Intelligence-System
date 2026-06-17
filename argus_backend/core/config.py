"""
Core configuration — reads from .env file.
All settings are centralised here. Never hardcode values elsewhere.
"""

from pathlib import Path

from pydantic_settings import BaseSettings
from pydantic import field_validator
from typing import List

BASE_DIR = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):

    # ── App ───────────────────────────────────────────────────────────────────
    APP_NAME: str = "ARGUS Financial Intelligence"
    VERSION: str = "2.0.0"
    DEBUG: bool = True

    @field_validator("DEBUG", "USE_REDIS", "USE_FINBERT", mode="before")
    @classmethod
    def parse_bool_setting(cls, value):
        if isinstance(value, str):
            normalised = value.strip().lower()
            if normalised in {"release", "production", "prod", "off", "no"}:
                return False
            if normalised in {"development", "dev", "on", "yes"}:
                return True
        return value

    # ── CORS ──────────────────────────────────────────────────────────────────
    # Add your frontend URL here. During dev both ports are allowed.
    CORS_ORIGINS: List[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
    ]

    # ── Database ──────────────────────────────────────────────────────────────
    # SQLite for development (no setup needed).
    # Change to postgresql://user:pass@host/db for production.
    DATABASE_URL: str = "sqlite:///./argus.db"

    @field_validator("DATABASE_URL", mode="after")
    @classmethod
    def normalise_sqlite_path(cls, value):
        if not isinstance(value, str) or not value.startswith("sqlite:///"):
            return value
        raw_path = value.replace("sqlite:///", "", 1)
        if raw_path in {":memory:", ""}:
            return value
        path = Path(raw_path)
        if path.is_absolute():
            return value
        if raw_path.startswith("./"):
            path = Path(raw_path[2:])
        return f"sqlite:///{(BASE_DIR / path).as_posix()}"

    # ── Redis cache ───────────────────────────────────────────────────────────
    # Optional. If Redis is not running, the app uses in-memory dict cache.
    REDIS_URL: str = "redis://localhost:6379"
    USE_REDIS: bool = False          # Set True when Redis is running

    # ── Cache TTLs (seconds) ──────────────────────────────────────────────────
    CACHE_TTL_QUOTE: int = 60        # Live quote: refresh every 60s
    CACHE_TTL_OHLCV: int = 300       # OHLCV candles: refresh every 5 min
    CACHE_TTL_FUNDAMENTAL: int = 3600  # Fundamentals: refresh hourly

    # ── Market Data ───────────────────────────────────────────────────────────
    # yfinance symbol suffix for NSE stocks. BSE uses .BO
    NSE_SUFFIX: str = ".NS"

    # These three indices are ALWAYS shown — never removed from watchlist.
    PERMANENT_INDICES: List[str] = ["^NSEI", "^BSESN", "^NSEBANK"]

    # Friendly display names for permanent indices
    INDEX_NAMES: dict = {
        "^NSEI":    "NIFTY 50",
        "^BSESN":   "SENSEX",
        "^NSEBANK": "BANK NIFTY",
    }

    # ── WebSocket ─────────────────────────────────────────────────────────────
    WS_TICK_INTERVAL: float = 2.0    # seconds between broadcast ticks

    # ── News API ──────────────────────────────────────────────────────────────
    # Prefer environment variables over hardcoded API keys.
    NEWS_API_KEY: str = ""
    NEWS_API_URL: str = "https://newsapi.org/v2/everything"
    NEWSDATA_API_KEY: str = ""
    NEWSDATA_API_URL: str = "https://newsdata.io/api/1/news"
    GNEWS_API_KEY: str = ""
    GNEWS_API_URL: str = "https://gnews.io/api/v4/search"

    # Local AI
    OLLAMA_URL: str = "http://localhost:11434"
    OLLAMA_CHAT_MODEL: str = "qwen2.5:3b"
    OLLAMA_EMBED_MODEL: str = "nomic-embed-text"
    USE_FINBERT: bool = True

    class Config:
        env_file = str(BASE_DIR / ".env")
        env_file_encoding = "utf-8"
        extra = "ignore"


settings = Settings()
