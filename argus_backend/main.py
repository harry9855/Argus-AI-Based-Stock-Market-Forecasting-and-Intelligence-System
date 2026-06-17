"""
ARGUS — AI Financial Intelligence Platform v4
FastAPI Backend — Main Entry Point
Schedulers:
  - Alert checker         — every 60 seconds
  - Prediction evaluator  — every 30 minutes
  - News refresh          — every 15 minutes
  - OI snapshot           — every 15 minutes (market hours)
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger
import logging
import os

# Keep TensorFlow/oneDNN import-time notices from looking like startup errors.
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
os.environ.setdefault("TF_ENABLE_ONEDNN_OPTS", "0")

from core.config import settings
from core.database import init_db, SessionLocal
from routers import market, watchlist, ai, portfolio, alerts, websocket, monitoring, fundamental, news, chat, wealth

logger = logging.getLogger("argus")
scheduler = AsyncIOScheduler()


# ─── Scheduled tasks ─────────────────────────────────────────────────────────

async def run_alert_checks():
    db = SessionLocal()
    try:
        from routers.alerts import check_all_alerts
        await check_all_alerts(db)
    except Exception as e:
        logger.error(f"[Scheduler] Alert check: {e}")
    finally:
        db.close()


async def run_prediction_evaluations():
    """Evaluate predictions whose horizon has expired."""
    try:
        from services.prediction_tracker import evaluate_expired_predictions
        evaluate_expired_predictions()
    except Exception as e:
        logger.error(f"[Scheduler] Prediction eval: {e}")


async def run_news_refresh():
    """Refresh RSS news feeds and save to DB."""
    try:
        from services.news_service import refresh_market_news
        refresh_market_news()
    except Exception as e:
        logger.error(f"[Scheduler] News refresh: {e}")


async def run_oi_snapshot():
    """Snapshot OI data for all watchlist stocks."""
    try:
        from ml.nse_scraper import get_oi_features
        from core.database import OISnapshot
        db = SessionLocal()
        from core.database import WatchlistItem
        symbols = [w.symbol for w in db.query(WatchlistItem).all()]
        for sym in symbols:
            oi = get_oi_features(sym)
            if oi.get("data_available"):
                snap = OISnapshot(
                    symbol          = sym,
                    expiry_date     = oi.get("expiry_date"),
                    pcr             = oi.get("pcr"),
                    pcr_signal      = oi.get("pcr_signal"),
                    max_pain        = oi.get("max_pain"),
                    max_pain_dist   = oi.get("max_pain_dist_pct"),
                    iv_percentile   = oi.get("iv_percentile"),
                    total_call_oi   = oi.get("total_call_oi"),
                    total_put_oi    = oi.get("total_put_oi"),
                    call_oi_change  = oi.get("call_oi_change"),
                    put_oi_change   = oi.get("put_oi_change"),
                    oi_signal       = oi.get("oi_signal"),
                    oi_buildup      = oi.get("oi_buildup"),
                    top_call_strike = oi.get("top_call_strike"),
                    top_put_strike  = oi.get("top_put_strike"),
                    underlying_price= oi.get("underlying_price"),
                )
                db.add(snap)
        db.commit()
        db.close()
    except Exception as e:
        logger.error(f"[Scheduler] OI snapshot: {e}")


# ─── Lifespan ─────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    print("ARGUS v4 Backend starting...")
    init_db()

    scheduler.add_job(run_alert_checks, IntervalTrigger(seconds=60),
                      id="alert_checker", replace_existing=True)
    scheduler.add_job(run_prediction_evaluations, IntervalTrigger(minutes=30),
                      id="prediction_evaluator", replace_existing=True)
    scheduler.add_job(run_news_refresh, IntervalTrigger(minutes=15),
                      id="news_refresh", replace_existing=True)
    scheduler.add_job(run_oi_snapshot, IntervalTrigger(minutes=15),
                      id="oi_snapshot", replace_existing=True)
    scheduler.start()

    print("Database initialised (all tables)")
    print("Schedulers started:")
    print("   - Alert checker        every 60s")
    print("   - Prediction evaluator every 30min")
    print("   - News refresh         every 15min")
    print("   - OI snapshot          every 15min")
    print("API: http://localhost:8000")
    print("Docs: http://localhost:8000/docs")

    yield

    scheduler.shutdown()
    print("ARGUS Backend shutting down")


# ─── App ─────────────────────────────────────────────────────────────────────

app = FastAPI(
    title       = "ARGUS AI Financial Intelligence API",
    description = "Backend for stock prediction, portfolio management, and ML monitoring",
    version     = "4.0.0",
    lifespan    = lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins     = settings.CORS_ORIGINS,
    allow_credentials = True,
    allow_methods     = ["*"],
    allow_headers     = ["*"],
)

app.include_router(market.router,     prefix="/api/market",     tags=["Market Data"])
app.include_router(watchlist.router,  prefix="/api/watchlist",  tags=["Watchlist"])
app.include_router(ai.router,         prefix="/api/ai",         tags=["AI & ML"])
app.include_router(portfolio.router,  prefix="/api/portfolio",  tags=["Portfolio"])
app.include_router(alerts.router,     prefix="/api/alerts",     tags=["Alerts"])
app.include_router(monitoring.router, prefix="/api/monitoring", tags=["Monitoring"])
app.include_router(fundamental.router,prefix="/api/fundamental",tags=["Fundamental Analysis"])
app.include_router(news.router,       prefix="/api/news",       tags=["News Sentiment"])
app.include_router(chat.router,       prefix="/api/chat",       tags=["AI Chat"])
app.include_router(wealth.router,     prefix="/api/wealth",     tags=["Wealth Management"])
app.include_router(websocket.router,  prefix="/ws",             tags=["WebSocket"])


@app.get("/", tags=["Health"])
async def root():
    return {"status":"online","app":"ARGUS Financial Intelligence","version":"4.0.0","docs":"/docs"}

@app.get("/health", tags=["Health"])
async def health():
    return {"status":"healthy","version":"4.0.0"}
