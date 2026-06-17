"""
/ws/market — WebSocket live market data broadcaster.
Fetches quotes for the user's watchlist every WS_TICK_INTERVAL seconds
and pushes them to all connected clients.

Frontend connects via: ws://localhost:8000/ws/market
"""

import asyncio
import json
from datetime import datetime
from typing import Set

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from core.config import settings
from core.database import SessionLocal, WatchlistItem as WatchlistModel
from routers.market import get_quote

router = APIRouter()

# ── Connection manager ────────────────────────────────────────────────────────

class ConnectionManager:
    def __init__(self):
        self.active: Set[WebSocket] = set()

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active.add(ws)
        print(f"[WS] Client connected. Total: {len(self.active)}")

    def disconnect(self, ws: WebSocket):
        self.active.discard(ws)
        print(f"[WS] Client disconnected. Total: {len(self.active)}")

    async def broadcast(self, message: dict):
        """Send to all connected clients. Remove dead connections."""
        dead = set()
        payload = json.dumps(message)
        for ws in self.active:
            try:
                await ws.send_text(payload)
            except Exception:
                dead.add(ws)
        for ws in dead:
            self.active.discard(ws)


manager = ConnectionManager()


# ── Tick fetcher ──────────────────────────────────────────────────────────────

async def fetch_ticks() -> list[dict]:
    """
    Fetch live quotes for all watchlist symbols + permanent indices.
    Returns list of tick dicts ready to broadcast.
    """
    db: Session = SessionLocal()
    try:
        items = db.query(WatchlistModel).all()
        symbols = [item.symbol for item in items]

        # Always include permanent indices even if DB seed hasn't run
        for idx in settings.PERMANENT_INDICES:
            if idx not in symbols:
                symbols.append(idx)

    finally:
        db.close()

    ticks = []
    for symbol in symbols:
        try:
            quote = await get_quote(symbol)
            ticks.append({
                "type":    "TICK",
                "payload": {
                    "symbol":         quote.symbol,
                    "ltp":            quote.price,
                    "change":         quote.change,
                    "change_percent": quote.change_percent,
                    "volume":         quote.volume,
                    "high":           quote.high,
                    "low":            quote.low,
                    "timestamp":      datetime.utcnow().isoformat(),
                },
            })
        except Exception:
            pass

    return ticks


# ── WebSocket endpoint ────────────────────────────────────────────────────────

@router.websocket("/market")
async def market_websocket(ws: WebSocket):
    """
    Connect to receive live market ticks.

    Message format sent to client:
    {
      "type": "TICK",
      "payload": {
        "symbol": "RELIANCE",
        "ltp": 2854.60,
        "change": 46.20,
        "change_percent": 1.65,
        "volume": 2840000,
        "timestamp": "2024-01-15T09:15:00"
      }
    }
    """
    await manager.connect(ws)
    try:
        while True:
            # Fetch and broadcast ticks
            ticks = await fetch_ticks()
            for tick in ticks:
                await manager.broadcast(tick)

            # Wait for next interval (also handle incoming client messages)
            try:
                await asyncio.wait_for(
                    ws.receive_text(),
                    timeout=settings.WS_TICK_INTERVAL
                )
            except asyncio.TimeoutError:
                pass   # Normal — just means no client message, continue loop

    except WebSocketDisconnect:
        manager.disconnect(ws)
    except Exception as e:
        print(f"[WS] Error: {e}")
        manager.disconnect(ws)
