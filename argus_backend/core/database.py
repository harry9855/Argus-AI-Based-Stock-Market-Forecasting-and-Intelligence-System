"""
ARGUS Database Layer v2
========================
Extended with:
  - PredictionRecord      — every ML prediction saved
  - PredictionEvaluation  — actual vs predicted after horizon expires
  - NewsArticle           — scraped news + sentiment
  - ModelVersion          — trained model registry + performance
  - RetrainingLog         — when/why model was retrained
  - OISnapshot            — NSE options chain snapshots
  - MarketBreadth         — advance/decline, 52w H/L data

All existing tables preserved.
"""

from sqlalchemy import (
    create_engine, Column, String, Float, Boolean,
    Integer, DateTime, Text, JSON, Index
)
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from datetime import datetime
from core.config import settings

connect_args = {"check_same_thread": False} if "sqlite" in settings.DATABASE_URL else {}
engine       = create_engine(settings.DATABASE_URL, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base         = declarative_base()


# ─────────────────────────────────────────────────────────────────────────────
# EXISTING TABLES (unchanged)
# ─────────────────────────────────────────────────────────────────────────────

class WatchlistItem(Base):
    __tablename__ = "watchlist"
    symbol       = Column(String, primary_key=True, index=True)
    display_name = Column(String, nullable=True)
    is_permanent = Column(Boolean, default=False)
    added_at     = Column(DateTime, default=datetime.utcnow)


# ─────────────────────────────────────────────────────────────────────────────
# NEW: Prediction Records — every prediction saved permanently
# ─────────────────────────────────────────────────────────────────────────────

class PredictionRecord(Base):
    __tablename__ = "prediction_records"

    id                  = Column(Integer, primary_key=True, autoincrement=True)
    symbol              = Column(String, nullable=False, index=True)
    horizon_key         = Column(String, nullable=False)           # 1W / 1M / 3M etc
    horizon_label       = Column(String, nullable=False)
    mode                = Column(String, nullable=False)           # short / long
    lookahead_days      = Column(Integer, nullable=False)

    # Timestamps
    predicted_at        = Column(DateTime, default=datetime.utcnow, index=True)
    evaluate_after      = Column(DateTime, nullable=False)         # predicted_at + lookahead

    # Prices
    price_at_prediction = Column(Float, nullable=False)
    predicted_price     = Column(Float, nullable=False)

    # Signal
    signal              = Column(String, nullable=False)           # BULLISH / BEARISH
    confidence          = Column(Float, nullable=False)
    p_bullish           = Column(Float, nullable=False)
    p_bearish           = Column(Float, nullable=False)
    risk_level          = Column(String, nullable=False)

    # Model outputs (individual)
    xgb_p_bullish       = Column(Float, nullable=True)
    lgb_p_bullish       = Column(Float, nullable=True)
    rf_p_bullish        = Column(Float, nullable=True)
    lstm_p_bullish      = Column(Float, nullable=True)
    trend_p_bullish     = Column(Float, nullable=True)
    meta_p_bullish      = Column(Float, nullable=True)

    # Context at prediction time
    news_sentiment      = Column(Float, nullable=True)
    global_sentiment    = Column(String, nullable=True)
    vix_at_prediction   = Column(Float, nullable=True)
    key_signal          = Column(Text, nullable=True)
    recommendation      = Column(Text, nullable=True)

    # Indicators snapshot (JSON)
    indicators_snapshot = Column(JSON, nullable=True)   # rsi, macd, bb, adx etc
    macro_snapshot      = Column(JSON, nullable=True)   # sp500, gold, usdinr etc
    oi_snapshot         = Column(JSON, nullable=True)   # pcr, max_pain, oi_signal

    # Model info
    model_version       = Column(String, nullable=True)
    feature_count       = Column(Integer, nullable=True)
    ensemble_accuracy   = Column(Float, nullable=True)

    # Evaluation status
    evaluated           = Column(Boolean, default=False)
    evaluation_id       = Column(Integer, nullable=True)

    __table_args__ = (
        Index("ix_pred_symbol_horizon", "symbol", "horizon_key"),
        Index("ix_pred_evaluate_after", "evaluate_after"),
    )


# ─────────────────────────────────────────────────────────────────────────────
# NEW: Prediction Evaluations — actual vs predicted
# ─────────────────────────────────────────────────────────────────────────────

class PredictionEvaluation(Base):
    __tablename__ = "prediction_evaluations"

    id                  = Column(Integer, primary_key=True, autoincrement=True)
    prediction_id       = Column(Integer, nullable=False, index=True)
    symbol              = Column(String, nullable=False, index=True)
    horizon_key         = Column(String, nullable=False)
    evaluated_at        = Column(DateTime, default=datetime.utcnow)

    # Prices
    predicted_price     = Column(Float, nullable=False)
    actual_price        = Column(Float, nullable=False)
    price_at_prediction = Column(Float, nullable=False)

    # Metrics
    price_error_pct     = Column(Float, nullable=True)   # % error
    mae                 = Column(Float, nullable=True)   # absolute error ₹
    rmse                = Column(Float, nullable=True)
    mape                = Column(Float, nullable=True)

    # Direction accuracy
    predicted_direction = Column(String, nullable=True)  # UP / DOWN
    actual_direction    = Column(String, nullable=True)
    direction_correct   = Column(Boolean, nullable=True)

    # Signal accuracy
    predicted_signal    = Column(String, nullable=True)  # BULLISH / BEARISH
    actual_signal       = Column(String, nullable=True)
    signal_correct      = Column(Boolean, nullable=True)

    # Result
    result              = Column(String, nullable=True)  # SUCCESS / FAIL / PARTIAL
    error_threshold     = Column(Float, nullable=True)   # threshold used

    # Retraining flags
    added_to_retrain    = Column(Boolean, default=False)
    retrain_reason      = Column(Text, nullable=True)


# ─────────────────────────────────────────────────────────────────────────────
# NEW: News Articles + Sentiment
# ─────────────────────────────────────────────────────────────────────────────

class PredictionError(Base):
    __tablename__ = "prediction_errors"

    id                  = Column(Integer, primary_key=True, autoincrement=True)
    prediction_id       = Column(Integer, nullable=False, index=True)
    evaluation_id       = Column(Integer, nullable=True, index=True)
    symbol              = Column(String, nullable=False, index=True)
    horizon_key         = Column(String, nullable=False, index=True)
    mode                = Column(String, nullable=False, index=True)
    model_version       = Column(String, nullable=True)

    predicted_price     = Column(Float, nullable=False)
    actual_price        = Column(Float, nullable=False)
    price_at_prediction = Column(Float, nullable=False)
    error_pct           = Column(Float, nullable=False)
    mae                 = Column(Float, nullable=True)
    rmse                = Column(Float, nullable=True)
    direction_failure   = Column(Boolean, default=False)
    signal_failure      = Column(Boolean, default=False)
    severity            = Column(String, nullable=False)

    market_condition    = Column(String, nullable=True)
    volatility          = Column(Float, nullable=True)
    root_causes         = Column(JSON, nullable=True)
    feature_snapshot    = Column(JSON, nullable=True)
    macro_snapshot      = Column(JSON, nullable=True)
    oi_snapshot         = Column(JSON, nullable=True)
    created_at          = Column(DateTime, default=datetime.utcnow, index=True)


class FailurePattern(Base):
    __tablename__ = "failure_patterns"

    id                  = Column(Integer, primary_key=True, autoincrement=True)
    pattern_key         = Column(String, nullable=False, unique=True, index=True)
    label               = Column(String, nullable=False)
    description         = Column(Text, nullable=True)
    symbols             = Column(JSON, nullable=True)
    horizons            = Column(JSON, nullable=True)
    modes               = Column(JSON, nullable=True)
    occurrences         = Column(Integer, default=1)
    avg_error_pct       = Column(Float, nullable=True)
    direction_fail_rate = Column(Float, nullable=True)
    last_seen_at        = Column(DateTime, default=datetime.utcnow, index=True)
    recommended_action  = Column(Text, nullable=True)


class NewsArticle(Base):
    __tablename__ = "news_articles"

    id              = Column(Integer, primary_key=True, autoincrement=True)
    symbol          = Column(String, nullable=True, index=True)   # None = market-wide
    headline        = Column(Text, nullable=False)
    source          = Column(String, nullable=True)
    url             = Column(String, nullable=True)
    published_at    = Column(DateTime, nullable=True, index=True)
    scraped_at      = Column(DateTime, default=datetime.utcnow)

    # Sentiment
    sentiment_score = Column(Float, nullable=True)    # -1 to +1
    sentiment_label = Column(String, nullable=True)   # POSITIVE / NEGATIVE / NEUTRAL
    bull_words      = Column(Integer, nullable=True)
    bear_words      = Column(Integer, nullable=True)

    # Category
    category        = Column(String, nullable=True)   # EARNINGS / MACRO / SECTOR / GLOBAL
    impact_score    = Column(Float, nullable=True)    # 0-1 estimated market impact


# ─────────────────────────────────────────────────────────────────────────────
# NEW: Model Versions — registry of all trained models
# ─────────────────────────────────────────────────────────────────────────────

class ModelVersion(Base):
    __tablename__ = "model_versions"

    id                  = Column(Integer, primary_key=True, autoincrement=True)
    version             = Column(String, nullable=False, unique=True)  # v1, v2, v3
    trained_at          = Column(DateTime, default=datetime.utcnow)
    horizon_key         = Column(String, nullable=True)
    symbol              = Column(String, nullable=True)   # None = universal

    # Performance metrics
    accuracy            = Column(Float, nullable=True)
    auc                 = Column(Float, nullable=True)
    f1_score            = Column(Float, nullable=True)
    rmse                = Column(Float, nullable=True)

    # Training info
    training_rows       = Column(Integer, nullable=True)
    feature_count       = Column(Integer, nullable=True)
    models_used         = Column(JSON, nullable=True)     # list of model names
    hyperparams         = Column(JSON, nullable=True)

    # Status
    is_active           = Column(Boolean, default=True)
    retrain_trigger     = Column(String, nullable=True)   # SCHEDULED / ACCURACY_DROP / MANUAL
    notes               = Column(Text, nullable=True)


# ─────────────────────────────────────────────────────────────────────────────
# NEW: Retraining Logs
# ─────────────────────────────────────────────────────────────────────────────

class RetrainingLog(Base):
    __tablename__ = "retraining_logs"

    id                  = Column(Integer, primary_key=True, autoincrement=True)
    triggered_at        = Column(DateTime, default=datetime.utcnow)
    trigger_reason      = Column(String, nullable=False)   # ACCURACY_DROP / SCHEDULED / MANUAL
    symbol              = Column(String, nullable=True)
    horizon_key         = Column(String, nullable=True)

    # Before vs after
    old_version         = Column(String, nullable=True)
    new_version         = Column(String, nullable=True)
    old_accuracy        = Column(Float, nullable=True)
    new_accuracy        = Column(Float, nullable=True)

    # Stats
    failed_predictions  = Column(Integer, nullable=True)
    total_predictions   = Column(Integer, nullable=True)
    accuracy_before     = Column(Float, nullable=True)
    accuracy_after      = Column(Float, nullable=True)

    status              = Column(String, nullable=True)    # SUCCESS / FAILED
    duration_seconds    = Column(Float, nullable=True)
    error_message       = Column(Text, nullable=True)


# ─────────────────────────────────────────────────────────────────────────────
# NEW: OI Snapshots — NSE options chain data snapshots
# ─────────────────────────────────────────────────────────────────────────────

class OISnapshot(Base):
    __tablename__ = "oi_snapshots"

    id              = Column(Integer, primary_key=True, autoincrement=True)
    symbol          = Column(String, nullable=False, index=True)
    snapshot_at     = Column(DateTime, default=datetime.utcnow, index=True)
    expiry_date     = Column(String, nullable=True)

    pcr             = Column(Float, nullable=True)
    pcr_signal      = Column(String, nullable=True)
    max_pain        = Column(Float, nullable=True)
    max_pain_dist   = Column(Float, nullable=True)
    iv_percentile   = Column(Float, nullable=True)
    total_call_oi   = Column(Integer, nullable=True)
    total_put_oi    = Column(Integer, nullable=True)
    call_oi_change  = Column(Integer, nullable=True)
    put_oi_change   = Column(Integer, nullable=True)
    oi_signal       = Column(String, nullable=True)
    oi_buildup      = Column(String, nullable=True)
    top_call_strike = Column(Float, nullable=True)
    top_put_strike  = Column(Float, nullable=True)
    underlying_price= Column(Float, nullable=True)


# ─────────────────────────────────────────────────────────────────────────────
# DB Lifecycle
# ─────────────────────────────────────────────────────────────────────────────

def init_db():
    """Create all tables and seed permanent indices."""
    Base.metadata.create_all(bind=engine)

    from routers.portfolio import TradeModel, PositionModel, CashModel
    from routers.alerts import AlertModel
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        for symbol, name in settings.INDEX_NAMES.items():
            exists = db.query(WatchlistItem).filter_by(symbol=symbol).first()
            if not exists:
                db.add(WatchlistItem(symbol=symbol, display_name=name, is_permanent=True))
        db.commit()
        print("Database initialised (all tables)")
    finally:
        db.close()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
