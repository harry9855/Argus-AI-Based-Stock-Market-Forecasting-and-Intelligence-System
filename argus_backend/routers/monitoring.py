"""
/api/monitoring — Model performance dashboard, prediction history,
retraining logs, and accuracy tracking.
"""

from fastapi import APIRouter, Query, HTTPException
from datetime import datetime, timedelta
from core.database import (
    SessionLocal, PredictionRecord, PredictionEvaluation,
    RetrainingLog, ModelVersion, NewsArticle, OISnapshot,
    PredictionError, FailurePattern
)
from services.prediction_tracker import get_accuracy_stats, should_retrain
from services.prediction_tracker import run_feedback_audit
from ml.offline_retrainer import retrain_artifact
from services.feedback_engine import (
    PERFORMANCE_THRESHOLDS,
    THRESHOLD_RATIONALE,
    retrain_decision,
    rolling_metrics,
    top_failure_reasons,
    trend_series,
)

router = APIRouter()


# ─── Prediction history ───────────────────────────────────────────────────────

@router.get("/predictions")
async def get_predictions(
    symbol:      str = Query(None),
    horizon_key: str = Query(None),
    limit:       int = Query(50),
    evaluated:   bool = Query(None),
):
    """All saved predictions with optional filters."""
    db = SessionLocal()
    try:
        q = db.query(PredictionRecord).order_by(PredictionRecord.predicted_at.desc())
        if symbol:      q = q.filter(PredictionRecord.symbol == symbol.upper())
        if horizon_key: q = q.filter(PredictionRecord.horizon_key == horizon_key)
        if evaluated is not None: q = q.filter(PredictionRecord.evaluated == evaluated)
        rows = q.limit(limit).all()
        return [
            {
                "id":                 r.id,
                "symbol":             r.symbol,
                "horizon_key":        r.horizon_key,
                "horizon_label":      r.horizon_label,
                "mode":               r.mode,
                "predicted_at":       r.predicted_at.isoformat(),
                "evaluate_after":     r.evaluate_after.isoformat(),
                "price_at_prediction":r.price_at_prediction,
                "predicted_price":    r.predicted_price,
                "signal":             r.signal,
                "confidence":         r.confidence,
                "risk_level":         r.risk_level,
                "news_sentiment":     r.news_sentiment,
                "key_signal":         r.key_signal,
                "recommendation":     r.recommendation,
                "evaluated":          r.evaluated,
                "evaluation_id":      r.evaluation_id,
                "ensemble_accuracy":  r.ensemble_accuracy,
            }
            for r in rows
        ]
    finally:
        db.close()


# ─── Evaluation history ───────────────────────────────────────────────────────

@router.get("/evaluations")
async def get_evaluations(
    symbol:      str  = Query(None),
    horizon_key: str  = Query(None),
    result:      str  = Query(None),   # SUCCESS / FAIL / PARTIAL
    limit:       int  = Query(50),
):
    db = SessionLocal()
    try:
        q = db.query(PredictionEvaluation).order_by(PredictionEvaluation.evaluated_at.desc())
        if symbol:      q = q.filter(PredictionEvaluation.symbol == symbol.upper())
        if horizon_key: q = q.filter(PredictionEvaluation.horizon_key == horizon_key)
        if result:      q = q.filter(PredictionEvaluation.result == result.upper())
        rows = q.limit(limit).all()
        return [
            {
                "id":                 r.id,
                "prediction_id":      r.prediction_id,
                "symbol":             r.symbol,
                "horizon_key":        r.horizon_key,
                "evaluated_at":       r.evaluated_at.isoformat(),
                "predicted_price":    r.predicted_price,
                "actual_price":       r.actual_price,
                "price_at_prediction":r.price_at_prediction,
                "price_error_pct":    r.price_error_pct,
                "mae":                r.mae,
                "rmse":               r.rmse,
                "mape":               r.mape,
                "predicted_direction": r.predicted_direction,
                "actual_direction":   r.actual_direction,
                "predicted_signal":   r.predicted_signal,
                "actual_signal":      r.actual_signal,
                "direction_correct":  r.direction_correct,
                "signal_correct":     r.signal_correct,
                "result":             r.result,
                "added_to_retrain":   r.added_to_retrain,
                "retrain_reason":     r.retrain_reason,
            }
            for r in rows
        ]
    finally:
        db.close()


# ─── Accuracy stats ───────────────────────────────────────────────────────────

@router.get("/accuracy")
async def get_accuracy(
    symbol:      str = Query(None),
    horizon_key: str = Query(None),
):
    """Aggregated accuracy stats."""
    stats = get_accuracy_stats(symbol, horizon_key)
    need_retrain, reason = should_retrain(symbol, horizon_key)
    return {
        **stats,
        "needs_retraining": need_retrain,
        "retrain_reason":   reason,
    }


# ─── Accuracy by symbol ───────────────────────────────────────────────────────

@router.get("/accuracy/by-symbol")
async def accuracy_by_symbol():
    """Accuracy breakdown per symbol."""
    db = SessionLocal()
    try:
        symbols = db.query(PredictionEvaluation.symbol).distinct().all()
        result  = []
        for (sym,) in symbols:
            stats = get_accuracy_stats(sym)
            if stats["total"] > 0:
                result.append({"symbol": sym, **stats})
        result.sort(key=lambda x: x["total"], reverse=True)
        return result
    finally:
        db.close()


# ─── Retraining logs ──────────────────────────────────────────────────────────

@router.get("/retraining-logs")
async def get_retraining_logs(limit: int = Query(20)):
    db = SessionLocal()
    try:
        rows = db.query(RetrainingLog).order_by(RetrainingLog.triggered_at.desc()).limit(limit).all()
        return [
            {
                "id":               r.id,
                "triggered_at":     r.triggered_at.isoformat(),
                "trigger_reason":   r.trigger_reason,
                "symbol":           r.symbol,
                "horizon_key":      r.horizon_key,
                "old_version":      r.old_version,
                "new_version":      r.new_version,
                "old_accuracy":     r.old_accuracy,
                "new_accuracy":     r.new_accuracy,
                "failed_predictions":r.failed_predictions,
                "total_predictions":r.total_predictions,
                "status":           r.status,
                "duration_seconds": r.duration_seconds,
                "error_message":    r.error_message,
            }
            for r in rows
        ]
    finally:
        db.close()


# ─── Model versions ───────────────────────────────────────────────────────────

@router.get("/model-versions")
async def get_model_versions():
    db = SessionLocal()
    try:
        rows = db.query(ModelVersion).order_by(ModelVersion.trained_at.desc()).all()
        return [
            {
                "id":            r.id,
                "version":       r.version,
                "trained_at":    r.trained_at.isoformat(),
                "horizon_key":   r.horizon_key,
                "accuracy":      r.accuracy,
                "auc":           r.auc,
                "f1_score":      r.f1_score,
                "training_rows": r.training_rows,
                "feature_count": r.feature_count,
                "models_used":   r.models_used,
                "is_active":     r.is_active,
                "retrain_trigger":r.retrain_trigger,
                "notes":         r.notes,
            }
            for r in rows
        ]
    finally:
        db.close()


# ─── OI snapshots ─────────────────────────────────────────────────────────────

@router.get("/oi-history/{symbol}")
async def get_oi_history(symbol: str, limit: int = Query(20)):
    db = SessionLocal()
    try:
        rows = (
            db.query(OISnapshot)
            .filter(OISnapshot.symbol == symbol.upper())
            .order_by(OISnapshot.snapshot_at.desc())
            .limit(limit)
            .all()
        )
        return [
            {
                "snapshot_at":   r.snapshot_at.isoformat(),
                "pcr":           r.pcr,
                "pcr_signal":    r.pcr_signal,
                "max_pain":      r.max_pain,
                "iv_percentile": r.iv_percentile,
                "total_call_oi": r.total_call_oi,
                "total_put_oi":  r.total_put_oi,
                "oi_signal":     r.oi_signal,
                "oi_buildup":    r.oi_buildup,
                "underlying_price": r.underlying_price,
            }
            for r in rows
        ]
    finally:
        db.close()


# ─── Dashboard summary ────────────────────────────────────────────────────────

@router.get("/dashboard")
async def monitoring_dashboard():
    """Single endpoint for the monitoring dashboard page."""
    db = SessionLocal()
    try:
        total_predictions = db.query(PredictionRecord).count()
        evaluated         = db.query(PredictionRecord).filter(PredictionRecord.evaluated==True).count()
        pending           = total_predictions - evaluated

        evals   = db.query(PredictionEvaluation).all()
        success = sum(1 for e in evals if e.result == "SUCCESS")
        fail    = sum(1 for e in evals if e.result == "FAIL")
        partial = sum(1 for e in evals if e.result == "PARTIAL")
        dir_acc = round(sum(1 for e in evals if e.direction_correct) / max(len(evals),1) * 100, 1)
        avg_err = round(sum(e.price_error_pct or 0 for e in evals) / max(len(evals),1), 2)
        rmse    = round((sum((e.rmse or 0) ** 2 for e in evals) / max(len(evals),1)) ** 0.5, 2)
        sig_acc = round(sum(1 for e in evals if e.signal_correct) / max(len(evals),1) * 100, 1)
        score   = round(max(0.0, dir_acc - avg_err * 4), 1)

        retrain_logs = db.query(RetrainingLog).order_by(RetrainingLog.triggered_at.desc()).limit(3).all()
        model_vers   = db.query(ModelVersion).filter(ModelVersion.is_active==True).all()

        # Recent news sentiment
        recent_news  = db.query(NewsArticle).order_by(NewsArticle.scraped_at.desc()).limit(5).all()
        news_scores  = [n.sentiment_score for n in recent_news if n.sentiment_score is not None]
        market_sent  = round(sum(news_scores)/len(news_scores), 3) if news_scores else 0.0

        return {
            "predictions": {
                "total":     total_predictions,
                "evaluated": evaluated,
                "pending":   pending,
                "success":   success,
                "fail":      fail,
                "partial":   partial,
            },
            "accuracy": {
                "direction_accuracy": dir_acc,
                "signal_accuracy":    sig_acc,
                "avg_error_pct":      avg_err,
                "mape":               avg_err,
                "rmse":               rmse,
                "sharpe_style_score": score,
                "success_rate":       round(success/max(len(evals),1)*100, 1),
            },
            "retraining": {
                "total_runs": db.query(RetrainingLog).count(),
                "last_run":   retrain_logs[0].triggered_at.isoformat() if retrain_logs else None,
                "last_reason":retrain_logs[0].trigger_reason if retrain_logs else None,
            },
            "models": {
                "active_count": len(model_vers),
                "versions":     [m.version for m in model_vers],
            },
            "sentiment": {
                "market_score": market_sent,
                "articles_24h": db.query(NewsArticle).filter(
                    NewsArticle.scraped_at >= datetime.utcnow() - timedelta(hours=24)
                ).count(),
            },
            "feedback": {
                "errors": db.query(PredictionError).count(),
                "patterns": db.query(FailurePattern).count(),
                "threshold_rationale": THRESHOLD_RATIONALE,
                "thresholds": PERFORMANCE_THRESHOLDS,
            },
        }
    finally:
        db.close()


@router.get("/feedback")
async def feedback_overview():
    db = SessionLocal()
    try:
        decisions = {
            mode: retrain_decision(db, mode=mode)
            for mode in ("intraday", "short", "long")
        }
        patterns = db.query(FailurePattern).order_by(FailurePattern.occurrences.desc()).limit(12).all()
        errors = db.query(PredictionError).order_by(PredictionError.created_at.desc()).limit(20).all()
        return {
            "thresholds": PERFORMANCE_THRESHOLDS,
            "threshold_rationale": THRESHOLD_RATIONALE,
            "quality": rolling_metrics(db),
            "decisions": decisions,
            "top_failure_reasons": top_failure_reasons(db),
            "patterns": [
                {
                    "id": p.id,
                    "pattern_key": p.pattern_key,
                    "label": p.label,
                    "description": p.description,
                    "occurrences": p.occurrences,
                    "avg_error_pct": p.avg_error_pct,
                    "direction_fail_rate": p.direction_fail_rate,
                    "symbols": p.symbols or [],
                    "horizons": p.horizons or [],
                    "modes": p.modes or [],
                    "last_seen_at": p.last_seen_at.isoformat() if p.last_seen_at else None,
                    "recommended_action": p.recommended_action,
                }
                for p in patterns
            ],
            "recent_errors": [
                {
                    "id": e.id,
                    "prediction_id": e.prediction_id,
                    "symbol": e.symbol,
                    "horizon_key": e.horizon_key,
                    "mode": e.mode,
                    "error_pct": e.error_pct,
                    "severity": e.severity,
                    "direction_failure": e.direction_failure,
                    "signal_failure": e.signal_failure,
                    "root_causes": e.root_causes or [],
                    "created_at": e.created_at.isoformat(),
                }
                for e in errors
            ],
        }
    finally:
        db.close()


@router.get("/trends")
async def performance_trends(days: int = 90):
    db = SessionLocal()
    try:
        return trend_series(db, days=days)
    finally:
        db.close()


@router.get("/drift")
async def drift_detection():
    db = SessionLocal()
    try:
        recent = db.query(PredictionError).order_by(PredictionError.created_at.desc()).limit(100).all()
        high_vix = sum(1 for e in recent if (e.volatility or 0) >= 22)
        direction_fails = sum(1 for e in recent if e.direction_failure)
        avg_error = round(sum(e.error_pct for e in recent) / max(len(recent), 1), 2)
        risk = "HIGH" if avg_error > 8 or direction_fails > len(recent) * 0.55 else "MEDIUM" if avg_error > 4 else "LOW"
        return {
            "risk": risk,
            "sample": len(recent),
            "avg_error_pct": avg_error,
            "high_volatility_failures": high_vix,
            "direction_failure_rate": round(direction_fails / max(len(recent), 1) * 100, 1),
            "signals": [
                {"label": "Feature drift", "status": "WATCH" if avg_error > 4 else "STABLE"},
                {"label": "Market drift", "status": "WATCH" if high_vix >= 3 else "STABLE"},
                {"label": "Regime drift", "status": "WATCH" if direction_fails > len(recent) * 0.5 else "STABLE"},
            ],
        }
    finally:
        db.close()


@router.post("/feedback/audit")
async def run_feedback_audit_endpoint(mode: str = Query(None), horizon_key: str = Query(None)):
    return run_feedback_audit(mode=mode, horizon_key=horizon_key)


@router.post("/retrain")
async def retrain_model_artifact(
    symbol: str = Query(...),
    horizon_key: str = Query(...),
    force: bool = Query(False),
):
    try:
        result = retrain_artifact(symbol, horizon_key, force=force)
        return {
            "accepted": result.accepted,
            "reason": result.reason,
            "version": result.version,
            "metrics": result.metrics,
            "old_metrics": result.old_metrics,
            "artifact_file": result.artifact_file,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
