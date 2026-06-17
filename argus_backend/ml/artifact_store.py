"""
Model artifact storage for ARGUS.

Artifacts are stored locally so ARGUS can serve a validated model without
training on every prediction request. SQLite keeps the registry metadata; the
pickle payload lives under argus_backend/model_artifacts.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any
import json
import re

import joblib

from core.database import ModelVersion, SessionLocal


ARTIFACT_DIR = Path(__file__).resolve().parents[1] / "model_artifacts"
ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)


def _safe_name(value: str | None) -> str:
    value = value or "universal"
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", value.upper()).strip("_") or "universal"


def artifact_path(version: str, symbol: str | None, horizon_key: str) -> Path:
    return ARTIFACT_DIR / f"{_safe_name(symbol)}_{_safe_name(horizon_key)}_{_safe_name(version)}.joblib"


def save_artifact(payload: dict[str, Any], symbol: str | None, horizon_key: str, version: str) -> Path:
    path = artifact_path(version, symbol, horizon_key)
    joblib.dump(payload, path)
    return path


def load_artifact(path: str | Path) -> dict[str, Any] | None:
    try:
        p = Path(path)
        if not p.exists():
            return None
        return joblib.load(p)
    except Exception:
        return None


def register_artifact(
    *,
    version: str,
    symbol: str | None,
    horizon_key: str,
    artifact_file: str,
    metrics: dict,
    models_used: list[str],
    feature_count: int,
    training_rows: int,
    trigger: str,
    accepted: bool,
    notes: str = "",
) -> None:
    db = SessionLocal()
    try:
        if accepted:
            q = db.query(ModelVersion).filter(ModelVersion.horizon_key == horizon_key)
            if symbol:
                q = q.filter(ModelVersion.symbol == symbol.upper())
            else:
                q = q.filter(ModelVersion.symbol == None)
            for row in q.all():
                row.is_active = False

        rec = ModelVersion(
            version=version,
            trained_at=datetime.utcnow(),
            horizon_key=horizon_key,
            symbol=symbol.upper() if symbol else None,
            accuracy=metrics.get("direction_accuracy", 0) / 100,
            auc=metrics.get("auc"),
            f1_score=metrics.get("f1"),
            rmse=metrics.get("rmse"),
            training_rows=training_rows,
            feature_count=feature_count,
            models_used=models_used,
            hyperparams={
                "artifact_file": artifact_file,
                "mape": metrics.get("mape"),
                "mae": metrics.get("mae"),
                "signal_accuracy": metrics.get("signal_accuracy"),
                "accepted": accepted,
            },
            is_active=accepted,
            retrain_trigger=trigger,
            notes=notes,
        )
        db.add(rec)
        db.commit()
    finally:
        db.close()


def active_artifact(symbol: str | None, horizon_key: str) -> tuple[ModelVersion, dict] | None:
    db = SessionLocal()
    try:
        symbol_norm = symbol.upper() if symbol else None
        candidates = []
        if symbol_norm:
            candidates.extend(
                db.query(ModelVersion)
                .filter(
                    ModelVersion.is_active == True,
                    ModelVersion.horizon_key == horizon_key,
                    ModelVersion.symbol == symbol_norm,
                )
                .order_by(ModelVersion.trained_at.desc())
                .all()
            )
        candidates.extend(
            db.query(ModelVersion)
            .filter(
                ModelVersion.is_active == True,
                ModelVersion.horizon_key == horizon_key,
                ModelVersion.symbol == None,
            )
            .order_by(ModelVersion.trained_at.desc())
            .all()
        )
        for rec in candidates:
            meta = rec.hyperparams or {}
            payload = load_artifact(meta.get("artifact_file"))
            if payload:
                return rec, payload
        return None
    finally:
        db.close()
