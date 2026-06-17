"""
Offline retraining pipeline for ARGUS model artifacts.

Pipeline:
1. Load historical market data.
2. Load failed prediction memory.
3. Build features and labels without look-ahead leakage.
4. Increase sample weights for rows matching failure patterns.
5. Train XGBoost / RandomForest and optional Ridge meta-stacker.
6. Walk-forward validate old vs candidate artifact.
7. Deploy only if MAPE, RMSE, and directional accuracy improve.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from math import sqrt
from typing import Any
import time

import numpy as np
import pandas as pd

from core.database import ModelVersion, PredictionError, RetrainingLog, SessionLocal
from ml.artifact_store import active_artifact, register_artifact, save_artifact
from ml.engine import (
    HORIZON_CONFIG,
    INTRADAY_CONFIG,
    LONG_WEIGHTS,
    SHORT_WEIGHTS,
    ARGUSMLEngine,
    build_features,
    build_intraday_features,
    build_labels,
    build_training_frame,
    safe_splits,
    train_xgboost,
    train_random_forest,
    ridge_meta_stack,
    trend_forecast_signal,
    _metrics,
)
from services.feedback_engine import retrain_decision


@dataclass
class RetrainResult:
    accepted: bool
    reason: str
    version: str
    metrics: dict[str, Any]
    old_metrics: dict[str, Any] | None
    artifact_file: str | None


def _price_metrics(close: pd.Series, idx, proba: np.ndarray, lookahead: int, threshold: float) -> dict:
    rows = []
    for date, p in zip(idx, proba):
        try:
            pos = close.index.get_loc(date)
            if isinstance(pos, slice) or pos + lookahead >= len(close):
                continue
            base = float(close.iloc[pos])
            actual = float(close.iloc[pos + lookahead])
            direction = 1 if p >= 0.5 else -1
            confidence = abs(float(p) - 0.5) * 2
            pred = base * (1 + direction * threshold * max(confidence, 0.25))
            rows.append((base, pred, actual, p))
        except Exception:
            continue
    if not rows:
        return {"mape": 999.0, "mae": 999.0, "rmse": 999.0, "direction_accuracy": 0.0, "signal_accuracy": 0.0}
    errors = [abs(pred - actual) for _, pred, actual, _ in rows]
    mape = [abs(pred - actual) / max(abs(actual), 1e-9) * 100 for _, pred, actual, _ in rows]
    dir_ok = [
        (pred > base and actual > base) or (pred <= base and actual <= base)
        for base, pred, actual, _ in rows
    ]
    return {
        "mape": round(float(np.mean(mape)), 2),
        "mae": round(float(np.mean(errors)), 2),
        "rmse": round(float(sqrt(np.mean([e * e for e in errors]))), 2),
        "direction_accuracy": round(float(np.mean(dir_ok) * 100), 1),
        "signal_accuracy": round(float(np.mean(dir_ok) * 100), 1),
    }


def _failure_memory(symbol: str | None, horizon_key: str | None, mode: str) -> list[PredictionError]:
    db = SessionLocal()
    try:
        q = db.query(PredictionError)
        if symbol:
            q = q.filter(PredictionError.symbol == symbol.upper())
        if horizon_key:
            q = q.filter(PredictionError.horizon_key == horizon_key)
        if mode:
            q = q.filter(PredictionError.mode == mode)
        return q.order_by(PredictionError.created_at.desc()).limit(500).all()
    finally:
        db.close()


def _sample_weights(features: pd.DataFrame, failures: list[PredictionError]) -> np.ndarray:
    weights = np.ones(len(features), dtype=np.float32)
    if not failures:
        return weights

    cause_keys = {
        cause.get("key")
        for err in failures
        for cause in (err.root_causes or [])
    }

    if "high_volatility" in cause_keys and "atr_pct" in features:
        weights[features["atr_pct"].fillna(0).values > features["atr_pct"].quantile(0.75)] *= 1.8
    if "rsi_misleading" in cause_keys and "rsi_14" in features:
        rsi = features["rsi_14"].fillna(50)
        weights[((rsi > 70) | (rsi < 30)).values] *= 1.6
    if "trend_cross_failed" in cause_keys and "ema_golden" in features:
        weights[features["ema_golden"].fillna(0).values == 1] *= 1.3
    if "large_price_shock" in cause_keys:
        for col in ["gap_up", "gap_down", "vol_surge"]:
            if col in features:
                weights[features[col].fillna(0).values == 1] *= 1.5
    if "options_extreme" in cause_keys:
        weights *= 1.1
    return np.clip(weights, 1.0, 4.0)


def _fit_xgb_weighted(X, y, weights):
    from xgboost import XGBClassifier

    m = XGBClassifier(
        n_estimators=420,
        max_depth=5,
        learning_rate=0.035,
        subsample=0.82,
        colsample_bytree=0.78,
        min_child_weight=3,
        gamma=0.1,
        reg_alpha=0.1,
        reg_lambda=1.0,
        scale_pos_weight=max((y == 0).sum(), 1) / max((y == 1).sum(), 1),
        eval_metric="logloss",
        random_state=42,
        verbosity=0,
    )
    m.fit(X, y, sample_weight=weights)
    return m


def _fit_rf_weighted(X, y, weights):
    from sklearn.ensemble import RandomForestClassifier

    m = RandomForestClassifier(
        n_estimators=300,
        max_depth=9,
        min_samples_leaf=3,
        class_weight="balanced",
        random_state=42,
        n_jobs=1,
    )
    m.fit(X, y, sample_weight=weights)
    return m


def _cv_candidate(X, y, idx, close, lookahead, threshold, mode, sample_weights):
    from sklearn.model_selection import TimeSeriesSplit

    n_splits, gap = safe_splits(len(X), lookahead)
    tscv = TimeSeriesSplit(n_splits=n_splits, gap=gap)
    probs, labels, dates = [], [], []
    for tr, te in tscv.split(X):
        if len(np.unique(y[tr])) < 2 or len(te) < 3:
            continue
        xgb = _fit_xgb_weighted(X[tr], y[tr], sample_weights[tr])
        xgb_p = xgb.predict_proba(X[te])[:, 1]
        if mode == "short" or mode == "intraday":
            rf = _fit_rf_weighted(X[tr], y[tr], sample_weights[tr])
            rf_p = rf.predict_proba(X[te])[:, 1]
            p = xgb_p * 0.70 + rf_p * 0.30 if mode == "short" else xgb_p * 0.65 + rf_p * 0.35
        else:
            p = xgb_p
        probs.extend(p)
        labels.extend(y[te])
        dates.extend(idx[te])

    probs = np.asarray(probs)
    labels = np.asarray(labels)
    acc, auc, f1 = _metrics(labels, probs)
    metrics = _price_metrics(close, dates, probs, lookahead, threshold)
    metrics.update({"accuracy": round(acc, 4), "auc": round(auc, 4), "f1": round(f1, 4), "cv_folds": n_splits})
    return metrics


def _artifact_predict_proba(payload: dict, X: np.ndarray) -> np.ndarray:
    xgb_p = payload["models"]["xgb"].predict_proba(X)[:, 1]
    rf = payload["models"].get("rf")
    if rf is not None:
        rf_p = rf.predict_proba(X)[:, 1]
        if payload["mode"] == "intraday":
            return xgb_p * 0.65 + rf_p * 0.35
        return xgb_p * SHORT_WEIGHTS["xgb"] + rf_p * SHORT_WEIGHTS["rf"]
    return xgb_p


def _evaluate_existing_artifact(payload: dict, features: pd.DataFrame, labels: pd.Series, close: pd.Series) -> dict | None:
    try:
        feature_names = payload["feature_names"]
        combined = pd.concat([features[feature_names], labels.rename("label")], axis=1).dropna()
        test = combined.tail(max(30, min(120, len(combined) // 4)))
        if len(test) < 20:
            return None
        X = test.drop("label", axis=1).values.astype(np.float32)
        y = test["label"].values.astype(int)
        p = _artifact_predict_proba(payload, X)
        acc, auc, f1 = _metrics(y, p)
        metrics = _price_metrics(close, test.index, p, payload["lookahead"], payload["threshold"])
        metrics.update({"accuracy": round(acc, 4), "auc": round(auc, 4), "f1": round(f1, 4)})
        return metrics
    except Exception:
        return None


def _is_improved(candidate: dict, old: dict | None, mode: str) -> tuple[bool, str]:
    if not old:
        if candidate["direction_accuracy"] >= 52 and candidate["mape"] < 25:
            return True, "No active artifact existed; candidate passed minimum validation gates."
        return False, "No active artifact existed, but candidate failed minimum validation gates."

    improved = (
        candidate["mape"] <= old["mape"] * 0.98
        and candidate["rmse"] <= old["rmse"] * 0.99
        and candidate["direction_accuracy"] >= old["direction_accuracy"]
    )
    if improved:
        return True, "Candidate improved MAPE, RMSE, and directional accuracy versus active artifact."
    return False, "Candidate did not improve all required deployment metrics."


def retrain_artifact(symbol: str, horizon_key: str, force: bool = False) -> RetrainResult:
    start = time.time()
    horizon_key = horizon_key.upper().strip()
    engine = ARGUSMLEngine()

    if horizon_key in INTRADAY_CONFIG:
        cfg = INTRADAY_CONFIG[horizon_key]
        mode = "intraday"
        df = engine._fetch_intraday(symbol, cfg["period"], cfg["interval"])
        lookahead = min(cfg["bars"], max(6, len(df) // 8))
        threshold = cfg["threshold"]
        features = build_intraday_features(df)
    else:
        if horizon_key not in HORIZON_CONFIG:
            raise ValueError(f"Unknown horizon {horizon_key}")
        cfg = HORIZON_CONFIG[horizon_key]
        mode = cfg["mode"]
        base_yrs = 10 if cfg["days"] > 504 else (7 if cfg["days"] > 126 else 5)
        df = engine._fetch(symbol, base_yrs)
        lookahead, threshold = engine._adapt(cfg, len(df))
        features = build_features(df, mode=mode)

    labels = build_labels(df["Close"], lookahead, threshold)
    combined, threshold, label_strategy = build_training_frame(
        features,
        df["Close"],
        lookahead,
        threshold,
        min_rows=180 if mode == "intraday" else 80,
    )
    if len(combined) < (180 if mode == "intraday" else 80):
        raise ValueError(f"Insufficient clean rows for offline retraining: {len(combined)}")

    X = combined.drop("label", axis=1).values.astype(np.float32)
    y = combined["label"].values.astype(int)
    if len(np.unique(y)) < 2:
        raise ValueError(f"Training labels contain only one class after adaptive labeling. Strategy={label_strategy}.")
    labels = combined["label"].reindex(features.index)

    db = SessionLocal()
    log = None
    try:
        decision = retrain_decision(db, mode=mode, horizon_key=horizon_key)
        if not force and not decision["should_retrain"]:
            log = RetrainingLog(
                trigger_reason=decision["decision"],
                symbol=symbol.upper(),
                horizon_key=horizon_key,
                old_version="active",
                status="SKIPPED",
                total_predictions=decision["metrics"].get("count", 0),
                error_message=decision["reason"],
                duration_seconds=round(time.time() - start, 2),
            )
            db.add(log)
            db.commit()
            return RetrainResult(False, decision["reason"], "", decision["metrics"], None, None)
    finally:
        db.close()

    failures = _failure_memory(symbol, horizon_key, mode)
    sample_weights = _sample_weights(combined.drop("label", axis=1), failures)
    candidate_metrics = _cv_candidate(X, y, combined.index, df["Close"], lookahead, threshold, mode, sample_weights)

    active = active_artifact(symbol, horizon_key)
    old_metrics = _evaluate_existing_artifact(active[1], features, labels, df["Close"]) if active else None
    accepted, reason = _is_improved(candidate_metrics, old_metrics, mode)

    xgb = _fit_xgb_weighted(X, y, sample_weights)
    rf = _fit_rf_weighted(X, y, sample_weights) if mode in {"short", "intraday"} else None
    version = f"{symbol.upper()}_{horizon_key}_{datetime.utcnow().strftime('%Y%m%d%H%M%S')}"
    payload = {
        "version": version,
        "symbol": symbol.upper(),
        "horizon_key": horizon_key,
        "mode": mode,
        "lookahead": lookahead,
        "threshold": threshold,
        "label_strategy": label_strategy,
        "feature_names": list(combined.drop("label", axis=1).columns),
        "models": {"xgb": xgb, "rf": rf},
        "metrics": candidate_metrics,
        "trained_at": datetime.utcnow().isoformat(),
        "failure_cases_used": len(failures),
        "sample_weight_summary": {
            "mean": round(float(sample_weights.mean()), 3),
            "max": round(float(sample_weights.max()), 3),
        },
    }
    artifact_file = str(save_artifact(payload, symbol, horizon_key, version))
    register_artifact(
        version=version,
        symbol=symbol,
        horizon_key=horizon_key,
        artifact_file=artifact_file,
        metrics=candidate_metrics,
        models_used=["XGBoost", "Random Forest"] if rf is not None else ["XGBoost", "Trend Forecaster"],
        feature_count=len(payload["feature_names"]),
        training_rows=len(combined),
        trigger="FORCED" if force else "PERFORMANCE_DEGRADATION",
        accepted=accepted,
        notes=f"{reason} Failure memory cases used: {len(failures)}.",
    )

    db = SessionLocal()
    try:
        log = RetrainingLog(
            trigger_reason="FORCED" if force else "PERFORMANCE_DEGRADATION",
            symbol=symbol.upper(),
            horizon_key=horizon_key,
            old_version=active[0].version if active else None,
            new_version=version if accepted else None,
            old_accuracy=(old_metrics or {}).get("direction_accuracy", 0) / 100 if old_metrics else None,
            new_accuracy=candidate_metrics.get("direction_accuracy", 0) / 100,
            failed_predictions=len(failures),
            total_predictions=len(combined),
            accuracy_before=(old_metrics or {}).get("direction_accuracy", 0) / 100 if old_metrics else None,
            accuracy_after=candidate_metrics.get("direction_accuracy", 0) / 100,
            status="SUCCESS" if accepted else "REJECTED",
            duration_seconds=round(time.time() - start, 2),
            error_message=reason,
        )
        db.add(log)
        db.commit()
    finally:
        db.close()

    return RetrainResult(accepted, reason, version, candidate_metrics, old_metrics, artifact_file)
