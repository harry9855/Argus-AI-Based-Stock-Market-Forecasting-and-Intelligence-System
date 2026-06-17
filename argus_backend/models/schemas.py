"""
Pydantic schemas — these define the exact shape of every API response.
The frontend TypeScript types in types/index.ts mirror these exactly.
"""

from pydantic import BaseModel, Field
from typing import Optional, List, Any
from datetime import datetime


# ── Generic wrappers ──────────────────────────────────────────────────────────

class ApiResponse(BaseModel):
    data: Any
    status: str = "success"
    message: Optional[str] = None
    timestamp: str = Field(default_factory=lambda: datetime.utcnow().isoformat())


# ── Market ────────────────────────────────────────────────────────────────────

class QuoteSchema(BaseModel):
    symbol: str
    name: str
    price: float
    change: float
    change_percent: float
    volume: int
    open: float
    high: float
    low: float
    prev_close: float
    market_cap: Optional[float] = None
    pe: Optional[float] = None
    high_52w: Optional[float] = None
    low_52w: Optional[float] = None
    sector: Optional[str] = None
    is_index: bool = False


class OHLCVSchema(BaseModel):
    timestamp: int
    date: str
    open: float
    high: float
    low: float
    close: float
    volume: int


class IndexSchema(BaseModel):
    symbol: str
    name: str
    value: float
    change: float
    change_percent: float
    high: float
    low: float
    open: float
    prev_close: float


# ── Watchlist ─────────────────────────────────────────────────────────────────

class WatchlistItemSchema(BaseModel):
    symbol: str
    display_name: Optional[str]
    is_permanent: bool
    added_at: datetime

    class Config:
        from_attributes = True


class AddWatchlistRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=20, description="NSE symbol e.g. RELIANCE")


# ── AI / ML ───────────────────────────────────────────────────────────────────

class TechnicalSignalSchema(BaseModel):
    indicator: str
    value: Any
    signal: str        # BUY | SELL | NEUTRAL
    strength: int      # 0–100


class SentimentSchema(BaseModel):
    overall: float
    label: str
    news: float
    social: float
    options: float
    momentum: float


class PredictionReasonSchema(BaseModel):
    factor: str
    impact: str        # POSITIVE | NEGATIVE | NEUTRAL
    weight: float
    description: str


class PredictionSchema(BaseModel):
    symbol: str
    horizon: str
    target_price: float
    current_price: float
    confidence: float
    trend: str
    reasoning: List[PredictionReasonSchema]
    generated_at: str


class AIInsightSchema(BaseModel):
    id: str
    insight_type: str
    title: str
    body: str
    confidence: float
    symbol: Optional[str]
    priority: str
    created_at: str


# ── Alerts ────────────────────────────────────────────────────────────────────

class AlertSchema(BaseModel):
    id: str
    symbol: str
    alert_type: str
    condition: str
    value: float
    is_active: bool
    triggered_at: Optional[datetime]
    created_at: datetime

    class Config:
        from_attributes = True


class CreateAlertRequest(BaseModel):
    symbol: str
    alert_type: str
    condition: str
    value: float


# ── Portfolio ─────────────────────────────────────────────────────────────────

class PositionSchema(BaseModel):
    symbol: str
    quantity: int
    avg_cost: float
    current_price: float
    invested: float
    current_value: float
    pnl: float
    pnl_percent: float

    class Config:
        from_attributes = True


class TradeRequest(BaseModel):
    symbol: str
    trade_type: str    # BUY | SELL
    quantity: int
    price: float
    is_paper: bool = True


# ── WebSocket ─────────────────────────────────────────────────────────────────

class TickSchema(BaseModel):
    symbol: str
    ltp: float
    change: float
    change_percent: float
    volume: int
    timestamp: str
