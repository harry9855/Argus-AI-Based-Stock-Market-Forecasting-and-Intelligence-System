"""
/api/alerts — Real alert management with background checking engine.
APScheduler checks every 60 seconds if any alert conditions are met.
"""

from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.orm import Session
from sqlalchemy import Column, String, Float, Boolean, DateTime, Text, text
from datetime import datetime
import uuid
import yfinance as yf
import pandas as pd

from core.database import get_db, Base, engine

router = APIRouter()

# ── Model ─────────────────────────────────────────────────────────────────────

class AlertModel(Base):
    __tablename__ = "alerts"
    id           = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    symbol       = Column(String, index=True)
    alert_type   = Column(String)   # PRICE_ABOVE, PRICE_BELOW, RSI_OVERBOUGHT, etc.
    condition    = Column(String)   # Human readable
    value        = Column(Float)    # Threshold value
    is_active    = Column(Boolean, default=True)
    triggered_at = Column(DateTime, nullable=True)
    trigger_price = Column(Float, nullable=True)
    trigger_message = Column(Text, nullable=True)
    created_at   = Column(DateTime, default=datetime.utcnow)

Base.metadata.create_all(bind=engine)


def _ensure_alert_columns():
    """SQLite create_all does not add columns to an existing table."""
    if "sqlite" not in str(engine.url):
        return
    with engine.begin() as conn:
        existing = {row[1] for row in conn.execute(text("PRAGMA table_info(alerts)")).fetchall()}
        if "trigger_price" not in existing:
            conn.execute(text("ALTER TABLE alerts ADD COLUMN trigger_price FLOAT"))
        if "trigger_message" not in existing:
            conn.execute(text("ALTER TABLE alerts ADD COLUMN trigger_message TEXT"))


_ensure_alert_columns()


def _yf_symbol(symbol: str) -> str:
    s = symbol.upper().strip()
    if s.startswith("^") or s.endswith((".NS", ".BO")):
        return s
    return f"{s}.NS"


def get_ohlcv_df(symbol: str, period: str = "6mo") -> pd.DataFrame:
    try:
        return yf.Ticker(_yf_symbol(symbol)).history(period=period, interval="1d")
    except Exception:
        return pd.DataFrame()


def calc_rsi(close: pd.Series, period: int = 14) -> float:
    delta = close.diff()
    gain = delta.clip(lower=0).rolling(period, min_periods=period).mean()
    loss = (-delta.clip(upper=0)).rolling(period, min_periods=period).mean()
    rsi = 100 - (100 / (1 + gain / loss.replace(0, pd.NA)))
    value = rsi.iloc[-1] if len(rsi) else 50
    return float(value) if pd.notna(value) else 50.0

# ── Alert checker (called by scheduler) ───────────────────────────────────────

async def check_all_alerts(db: Session):
    """
    Check all active alerts against live prices.
    Called every 60 seconds by APScheduler.
    """
    alerts = db.query(AlertModel).filter_by(is_active=True).all()
    if not alerts:
        return

    triggered = []
    for alert in alerts:
        try:
            from routers.market import get_quote

            quote = await get_quote(alert.symbol)
            price = quote.price
            fired = False
            metric = price

            if alert.alert_type == "PRICE_ABOVE":
                fired = price >= alert.value
            elif alert.alert_type == "PRICE_BELOW":
                fired = price <= alert.value
            elif alert.alert_type == "VOLUME_SURGE":
                # Volume > N times 20-day average
                df = get_ohlcv_df(alert.symbol)
                if not df.empty:
                    avg_vol = df["Volume"].rolling(20).mean().iloc[-1]
                    metric = quote.volume
                    fired   = quote.volume >= (avg_vol * alert.value)
            elif alert.alert_type == "RSI_OVERBOUGHT":
                df  = get_ohlcv_df(alert.symbol)
                rsi = calc_rsi(df["Close"]) if not df.empty else 50
                metric = rsi
                fired = rsi >= alert.value
            elif alert.alert_type == "RSI_OVERSOLD":
                df  = get_ohlcv_df(alert.symbol)
                rsi = calc_rsi(df["Close"]) if not df.empty else 50
                metric = rsi
                fired = rsi <= alert.value
            elif alert.alert_type == "BREAKOUT":
                df = get_ohlcv_df(alert.symbol)
                if not df.empty:
                    high20 = df["High"].rolling(20).max().iloc[-2]
                    fired  = price >= high20
            elif alert.alert_type == "BREAKDOWN":
                df = get_ohlcv_df(alert.symbol)
                if not df.empty:
                    low20 = df["Low"].rolling(20).min().iloc[-2]
                    fired = price <= low20
            elif alert.alert_type == "EMA200_CROSS_ABOVE":
                df = get_ohlcv_df(alert.symbol, period="1y")
                if len(df) >= 200:
                    ema200 = df["Close"].ewm(span=200, adjust=False).mean().iloc[-1]
                    metric = ema200
                    fired = price >= ema200

            if fired:
                alert.is_active    = False
                alert.triggered_at = datetime.utcnow()
                alert.trigger_price = float(price)
                alert.trigger_message = (
                    f"{alert.symbol} triggered {alert.condition} at price Rs {price:,.2f}; "
                    f"observed value {float(metric):,.2f}"
                )
                triggered.append(alert.symbol)

        except Exception as e:
            print(f"[Alert Check] Error checking {alert.symbol}: {e}")

    if triggered:
        db.commit()
        print(f"[Alert Check] Triggered: {triggered}")


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/")
async def get_alerts(db: Session = Depends(get_db)):
    """Get all alerts sorted by most recent first."""
    alerts = db.query(AlertModel).order_by(AlertModel.created_at.desc()).all()
    return [{
        "id":           a.id,
        "symbol":       a.symbol,
        "alert_type":   a.alert_type,
        "condition":    a.condition,
        "value":        a.value,
        "is_active":    a.is_active,
        "triggered_at": a.triggered_at.isoformat() if a.triggered_at else None,
        "trigger_price": a.trigger_price,
        "trigger_message": a.trigger_message,
        "created_at":   a.created_at.isoformat(),
    } for a in alerts]


@router.post("/")
async def create_alert(payload: dict, db: Session = Depends(get_db)):
    """
    Create a new price/RSI/volume alert.
    Body: { symbol, alert_type, value, condition(optional) }
    """
    symbol     = str(payload.get("symbol", "")).upper().strip()
    alert_type = str(payload.get("alert_type", "")).upper().strip()
    try:
        value = float(payload.get("value", 0))
    except (TypeError, ValueError):
        raise HTTPException(400, "Value must be a number")

    if not symbol:
        raise HTTPException(400, "Symbol required")
    if not alert_type:
        raise HTTPException(400, "alert_type required")
    if value <= 0:
        raise HTTPException(400, "Value must be positive")

    VALID_TYPES = [
        "PRICE_ABOVE", "PRICE_BELOW",
        "RSI_OVERBOUGHT", "RSI_OVERSOLD",
        "VOLUME_SURGE", "BREAKOUT", "BREAKDOWN", "EMA200_CROSS_ABOVE"
    ]
    if alert_type not in VALID_TYPES:
        raise HTTPException(400, f"Invalid type. Use: {VALID_TYPES}")

    # Check max 20 active alerts
    active_count = db.query(AlertModel).filter_by(is_active=True).count()
    if active_count >= 20:
        raise HTTPException(400, "Maximum 20 active alerts allowed. Delete some first.")

    # Auto-generate condition text
    conditions = {
        "PRICE_ABOVE":    f"Price crosses above ₹{value:,.2f}",
        "PRICE_BELOW":    f"Price drops below ₹{value:,.2f}",
        "RSI_OVERBOUGHT": f"RSI rises above {value}",
        "RSI_OVERSOLD":   f"RSI drops below {value}",
        "VOLUME_SURGE":   f"Volume exceeds {value}x 20-day average",
        "BREAKOUT":       f"Price breaks 20-day high",
        "BREAKDOWN":      f"Price breaks 20-day low",
        "EMA200_CROSS_ABOVE": "Price crosses above 200 EMA",
    }
    condition = payload.get("condition") or conditions.get(alert_type, "")

    alert = AlertModel(
        symbol=symbol, alert_type=alert_type,
        condition=condition, value=value
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)

    return {
        "id":         alert.id,
        "symbol":     alert.symbol,
        "alert_type": alert.alert_type,
        "condition":  alert.condition,
        "value":      alert.value,
        "is_active":  alert.is_active,
        "trigger_price": alert.trigger_price,
        "trigger_message": alert.trigger_message,
        "created_at": alert.created_at.isoformat(),
        "message":    f"Alert created: {alert.symbol} — {alert.condition}",
    }


@router.delete("/{alert_id}")
async def delete_alert(alert_id: str, db: Session = Depends(get_db)):
    """Delete an alert by ID."""
    alert = db.query(AlertModel).filter_by(id=alert_id).first()
    if not alert:
        raise HTTPException(404, "Alert not found")
    db.delete(alert)
    db.commit()
    return {"status": "success", "message": f"Alert {alert_id} deleted"}


@router.put("/{alert_id}/toggle")
async def toggle_alert(alert_id: str, db: Session = Depends(get_db)):
    """Pause or resume an alert."""
    alert = db.query(AlertModel).filter_by(id=alert_id).first()
    if not alert:
        raise HTTPException(404, "Alert not found")
    alert.is_active    = not alert.is_active
    alert.triggered_at = None if alert.is_active else alert.triggered_at
    db.commit()
    return {
        "id":       alert.id,
        "is_active":alert.is_active,
        "message":  f"Alert {'activated' if alert.is_active else 'paused'}",
    }


@router.delete("/")
async def clear_triggered(db: Session = Depends(get_db)):
    """Clear all triggered (inactive) alerts."""
    deleted = db.query(AlertModel).filter_by(is_active=False).delete()
    db.commit()
    return {"status": "success", "message": f"Cleared {deleted} triggered alerts"}
