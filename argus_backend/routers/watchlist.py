"""
/api/watchlist — user watchlist management.
NIFTY 50, SENSEX, BANK NIFTY are always present (is_permanent=True).
User can add/remove any NSE stock symbol.
"""

from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.orm import Session
from typing import List
from datetime import datetime
import uuid

from core.database import get_db, WatchlistItem as WatchlistModel
from core.config import settings
from models.schemas import WatchlistItemSchema, AddWatchlistRequest, QuoteSchema
from routers.market import get_quote

router = APIRouter()


@router.get("/", response_model=List[WatchlistItemSchema])
async def get_watchlist(db: Session = Depends(get_db)):
    """Return all watchlist items. Permanent indices always at top."""
    items = db.query(WatchlistModel).order_by(
        WatchlistModel.is_permanent.desc(),
        WatchlistModel.added_at.asc()
    ).all()
    return items


@router.get("/with-quotes", response_model=List[QuoteSchema])
async def get_watchlist_with_quotes(db: Session = Depends(get_db)):
    """
    Return watchlist items with live price data attached.
    This is the main endpoint the frontend dashboard calls.
    Always includes NIFTY/SENSEX/BANKNIFTY at top.
    """
    items = db.query(WatchlistModel).order_by(
        WatchlistModel.is_permanent.desc(),
        WatchlistModel.added_at.asc()
    ).all()

    quotes = []
    for item in items:
        try:
            quote = await get_quote(item.symbol)
            # Override display name with our stored name for indices
            if item.display_name:
                quote.name = item.display_name
            quotes.append(quote)
        except Exception:
            pass    # Symbol fetch failed — skip gracefully

    return quotes


@router.post("/add", response_model=WatchlistItemSchema)
async def add_to_watchlist(
    payload: AddWatchlistRequest,
    db: Session = Depends(get_db)
):
    """
    Add a stock to the watchlist.
    Symbol is validated by fetching a live quote first.
    Max 30 user-added stocks (not counting permanent indices).
    """
    symbol = payload.symbol.upper().strip()

    # Block adding permanent index symbols manually (they're already there)
    if symbol in settings.PERMANENT_INDICES:
        raise HTTPException(status_code=400, detail="Indices are always present and cannot be re-added")

    # Check already exists
    existing = db.query(WatchlistModel).filter_by(symbol=symbol).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"{symbol} is already in your watchlist")

    # Check limit (30 user stocks max)
    user_count = db.query(WatchlistModel).filter_by(is_permanent=False).count()
    if user_count >= 30:
        raise HTTPException(status_code=400, detail="Watchlist limit is 30 stocks. Remove one first.")

    # Validate symbol exists by fetching quote
    try:
        quote = await get_quote(symbol)
    except HTTPException:
        raise HTTPException(status_code=404, detail=f"Symbol '{symbol}' not found on NSE. Try: RELIANCE, TCS, INFY")

    item = WatchlistModel(
        symbol       = symbol,
        display_name = quote.name,
        is_permanent = False,
        added_at     = datetime.utcnow(),
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.delete("/{symbol}")
async def remove_from_watchlist(symbol: str, db: Session = Depends(get_db)):
    """
    Remove a stock from the watchlist.
    Permanent indices (NIFTY/SENSEX/BANKNIFTY) cannot be removed.
    """
    symbol = symbol.upper().strip()
    item = db.query(WatchlistModel).filter_by(symbol=symbol).first()

    if not item:
        raise HTTPException(status_code=404, detail=f"{symbol} not in watchlist")

    if item.is_permanent:
        raise HTTPException(status_code=403, detail=f"{item.display_name} is a permanent index and cannot be removed")

    db.delete(item)
    db.commit()
    return {"status": "success", "message": f"{symbol} removed from watchlist"}
