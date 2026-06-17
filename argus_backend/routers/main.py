"""
ARGUS — AI Financial Intelligence Platform
FastAPI Backend — Main Entry Point with APScheduler
Step 5: Added /api/news and /api/fundamental routers
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger

from core.config import settings
from core.database import init_db, SessionLocal
from routers import market, watchlist, ai, portfolio, alerts, websocket

# Step 5 — new routers
from routers import news, fundamental


# ── Scheduler setup ───────────────────────────────────────────────────────────
scheduler = AsyncIOScheduler()


async def run_alert_checks():
    """Called every 60 seconds to check all active alerts."""
    db = SessionLocal()
    try:
        from routers.alerts import check_all_alerts
        await check_all_alerts(db)
    except Exception as e:
        print(f"[Scheduler] Alert check error: {e}")
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup and shutdown events."""
    print("ARGUS Backend starting...")
    init_db()

    # Start alert checker — every 60 seconds
    scheduler.add_job(
        run_alert_checks,
        trigger=IntervalTrigger(seconds=60),
        id="alert_checker",
        replace_existing=True,
    )
    scheduler.start()
    print("Alert checker started (every 60s)")
    print("Database initialised")
    print("Step 5: News + Fundamental endpoints active")
    print("API running at http://localhost:8000")
    print("Docs at http://localhost:8000/docs")

    yield

    scheduler.shutdown()
    print("ARGUS Backend shutting down...")


app = FastAPI(
    title="ARGUS AI Financial Intelligence API",
    description="Backend API for stock market prediction and wealth management",
    version="2.5.0",
    lifespan=lifespan,
)

# ── CORS ──────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routers ───────────────────────────────────────────────────────────────────
app.include_router(market.router,      prefix="/api/market",      tags=["Market Data"])
app.include_router(watchlist.router,   prefix="/api/watchlist",   tags=["Watchlist"])
app.include_router(ai.router,          prefix="/api/ai",          tags=["AI & ML"])
app.include_router(portfolio.router,   prefix="/api/portfolio",   tags=["Portfolio"])
app.include_router(alerts.router,      prefix="/api/alerts",      tags=["Alerts"])
app.include_router(websocket.router,   prefix="/ws",              tags=["WebSocket"])
# Step 5
app.include_router(news.router,        prefix="/api/news",        tags=["News & Sentiment"])
app.include_router(fundamental.router, prefix="/api/fundamental", tags=["Fundamentals"])


@app.get("/", tags=["Health"])
async def root():
    return {
        "status":  "online",
        "app":     "ARGUS Financial Intelligence",
        "version": "2.5.0",
        "docs":    "/docs",
        "step5":   ["GET /api/news/{symbol}", "GET /api/news/sentiment/{symbol}",
                    "GET /api/news/market/india", "GET /api/fundamental/{symbol}",
                    "GET /api/fundamental/quick/{symbol}"],
    }


@app.get("/health", tags=["Health"])
async def health():
    return {"status": "healthy"}
