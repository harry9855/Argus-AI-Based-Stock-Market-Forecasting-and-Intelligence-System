"""
/api/portfolio — Complete portfolio management.
Supports:
  1. Manual entry (type your holdings)
  2. CSV import (export from Groww/Zerodha/Upstox)
  3. Paper trading (virtual money)
"""

from fastapi import APIRouter, HTTPException, Depends, UploadFile, File
from sqlalchemy.orm import Session
from sqlalchemy import Column, String, Float, Integer, Boolean, DateTime, Text
from datetime import datetime
import uuid
import csv
import io
import json

from core.database import get_db, Base, engine
from core.config import settings

router = APIRouter()


# ── ORM Models ────────────────────────────────────────────────────────────────

class TradeModel(Base):
    __tablename__ = "trades"
    id          = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    symbol      = Column(String, index=True)
    trade_type  = Column(String)        # BUY or SELL
    quantity    = Column(Integer)
    price       = Column(Float)
    total_value = Column(Float)
    is_paper    = Column(Boolean, default=False)
    source      = Column(String, default="manual")   # manual, groww_csv, zerodha_csv, paper
    notes       = Column(String, nullable=True)
    created_at  = Column(DateTime, default=datetime.utcnow)


class PositionModel(Base):
    __tablename__ = "positions"
    symbol      = Column(String, primary_key=True)
    name        = Column(String, nullable=True)
    sector      = Column(String, nullable=True)
    quantity    = Column(Integer, default=0)
    avg_cost    = Column(Float, default=0)
    is_paper    = Column(Boolean, default=False)
    source      = Column(String, default="manual")
    created_at  = Column(DateTime, default=datetime.utcnow)
    updated_at  = Column(DateTime, default=datetime.utcnow)


class CashModel(Base):
    __tablename__ = "cash_balance"
    id          = Column(Integer, primary_key=True, default=1)
    balance     = Column(Float, default=500000.0)
    updated_at  = Column(DateTime, default=datetime.utcnow)


Base.metadata.create_all(bind=engine)


# ── Helpers ───────────────────────────────────────────────────────────────────

def get_or_create_cash(db: Session) -> CashModel:
    cash = db.query(CashModel).filter_by(id=1).first()
    if not cash:
        cash = CashModel(id=1, balance=500000.0)
        db.add(cash)
        db.commit()
        db.refresh(cash)
    return cash


def nse_to_yf(symbol: str) -> str:
    """Convert plain NSE symbol to yfinance format."""
    symbol = symbol.upper().strip()
    if symbol.startswith("^"):
        return symbol
    if symbol.endswith(".NS") or symbol.endswith(".BO"):
        return symbol
    return f"{symbol}.NS"


async def get_live_quote(symbol: str):
    """Fetch live quote for a symbol using yfinance."""
    import yfinance as yf
    try:
        info  = yf.Ticker(nse_to_yf(symbol)).info
        price = float(info.get("currentPrice") or info.get("regularMarketPrice") or 0)
        prev  = float(info.get("previousClose") or price)
        name  = info.get("longName") or info.get("shortName") or symbol
        sector = info.get("sector") or "Unknown"
        change     = round(price - prev, 2)
        change_pct = round((change / prev * 100) if prev else 0, 2)
        return {
            "price": price, "prev": prev, "name": name,
            "sector": sector, "change": change, "change_pct": change_pct
        }
    except Exception:
        return {"price": 0, "prev": 0, "name": symbol, "sector": "Unknown",
                "change": 0, "change_pct": 0}


# ── Groww CSV Column Mappings ──────────────────────────────────────────────────
# Groww exports portfolio CSV with these columns:
GROWW_COLUMNS = {
    "symbol":   ["Symbol", "Stock Symbol", "Instrument"],
    "quantity": ["Quantity", "Qty", "Holdings"],
    "avg_cost": ["Average Cost", "Avg Cost", "Average Price", "Avg Price", "Buy Price"],
    "name":     ["Stock Name", "Name", "Company Name"],
}

ZERODHA_COLUMNS = {
    "symbol":   ["Instrument", "Symbol"],
    "quantity": ["Qty.", "Quantity"],
    "avg_cost": ["Avg. cost", "Average Cost", "Avg Cost"],
    "name":     ["Instrument", "Symbol"],
}

UPSTOX_COLUMNS = {
    "symbol":   ["Symbol", "Scrip"],
    "quantity": ["Quantity", "Qty"],
    "avg_cost": ["Avg. Buy Price", "Average Price"],
    "name":     ["Company", "Symbol"],
}


def find_column(headers: list, candidates: list) -> str | None:
    """Find which column name matches from a list of candidates."""
    headers_lower = [h.strip().lower() for h in headers]
    for candidate in candidates:
        if candidate.lower() in headers_lower:
            idx = headers_lower.index(candidate.lower())
            return headers[idx]
    return None


def parse_csv_portfolio(content: str, broker: str = "groww") -> list[dict]:
    """
    Parse broker CSV and extract positions.
    Returns list of {symbol, quantity, avg_cost, name}
    """
    reader  = csv.DictReader(io.StringIO(content))
    headers = reader.fieldnames or []

    # Select column mapping based on broker
    mapping = GROWW_COLUMNS if broker == "groww" else \
              ZERODHA_COLUMNS if broker == "zerodha" else \
              UPSTOX_COLUMNS

    sym_col  = find_column(list(headers), mapping["symbol"])
    qty_col  = find_column(list(headers), mapping["quantity"])
    cost_col = find_column(list(headers), mapping["avg_cost"])
    name_col = find_column(list(headers), mapping.get("name", []))

    if not sym_col or not qty_col or not cost_col:
        raise ValueError(
            f"Could not find required columns. Found: {headers}. "
            f"Looking for: Symbol, Quantity, Average Cost"
        )

    positions = []
    for row in reader:
        try:
            symbol   = str(row.get(sym_col, "")).strip().upper()
            quantity = int(float(str(row.get(qty_col, "0")).replace(",", "").strip()))
            avg_cost = float(str(row.get(cost_col, "0")).replace(",", "").replace("₹", "").strip())
            name     = str(row.get(name_col or sym_col, symbol)).strip()

            # Skip empty rows or invalid data
            if not symbol or quantity <= 0 or avg_cost <= 0:
                continue

            # Remove .NS or .BO suffix if present (Zerodha adds it)
            symbol = symbol.replace(".NS", "").replace(".BO", "").replace("-EQ", "")

            positions.append({
                "symbol":   symbol,
                "quantity": quantity,
                "avg_cost": avg_cost,
                "name":     name,
            })
        except (ValueError, KeyError):
            continue

    return positions


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/")
async def get_portfolio(db: Session = Depends(get_db)):
    """
    Get full portfolio with live NSE prices and real P&L.
    Fetches live price for every position from yfinance.
    """
    positions = db.query(PositionModel).filter(PositionModel.quantity > 0).all()
    cash      = get_or_create_cash(db)

    enriched       = []
    total_invested = 0
    total_current  = 0
    total_day_pnl  = 0

    for pos in positions:
        quote = await get_live_quote(pos.symbol)
        price = quote["price"] or pos.avg_cost

        invested      = round(pos.avg_cost * pos.quantity, 2)
        current_value = round(price * pos.quantity, 2)
        pnl           = round(current_value - invested, 2)
        pnl_pct       = round((pnl / invested * 100) if invested > 0 else 0, 2)
        day_pnl       = round(quote["change"] * pos.quantity, 2)

        total_invested += invested
        total_current  += current_value
        total_day_pnl  += day_pnl

        enriched.append({
            "symbol":         pos.symbol,
            "name":           pos.name or quote["name"],
            "sector":         pos.sector or quote["sector"],
            "quantity":       pos.quantity,
            "avg_cost":       round(pos.avg_cost, 2),
            "current_price":  round(price, 2),
            "change":         quote["change"],
            "change_percent": quote["change_pct"],
            "invested":       invested,
            "current_value":  current_value,
            "pnl":            pnl,
            "pnl_percent":    pnl_pct,
            "day_pnl":        day_pnl,
            "source":         pos.source,
        })

    total_pnl     = round(total_current - total_invested, 2)
    total_pnl_pct = round((total_pnl / total_invested * 100) if total_invested > 0 else 0, 2)
    day_pnl_pct   = round((total_day_pnl / total_current * 100) if total_current > 0 else 0, 2)

    return {
        "positions":         enriched,
        "total_invested":    round(total_invested, 2),
        "current_value":     round(total_current, 2),
        "total_pnl":         round(total_pnl, 2),
        "total_pnl_percent": round(total_pnl_pct, 2),
        "day_pnl":           round(total_day_pnl, 2),
        "day_pnl_percent":   round(day_pnl_pct, 2),
        "cash_balance":      round(cash.balance, 2),
        "total_value":       round(total_current + cash.balance, 2),
        "positions_count":   len(enriched),
    }


@router.post("/import-csv")
async def import_from_csv(
    file:   UploadFile = File(...),
    broker: str = "groww",
    db:     Session = Depends(get_db)
):
    """
    Import portfolio from broker CSV export.
    
    Supported brokers: groww, zerodha, upstox
    
    How to export from Groww:
      1. Open Groww app → Portfolio
      2. Click ⋮ (three dots) → Download Statement
      3. Choose Holdings → Download CSV
      4. Upload that CSV here
      
    How to export from Zerodha Kite:
      1. Go to Console → Portfolio → Holdings
      2. Click Download → CSV
      
    How to export from Upstox:
      1. Go to Portfolio → Holdings
      2. Click Export → CSV
    """
    if not file.filename.endswith(".csv"):
        raise HTTPException(400, "Only CSV files supported")

    content = (await file.read()).decode("utf-8-sig")  # utf-8-sig handles BOM
    broker  = broker.lower().strip()

    if broker not in ("groww", "zerodha", "upstox", "auto"):
        raise HTTPException(400, "broker must be: groww, zerodha, upstox, auto")

    try:
        # Auto-detect broker from headers if broker="auto"
        if broker == "auto":
            first_line = content.split("\n")[0].lower()
            if "avg. cost" in first_line or "qty." in first_line:
                broker = "zerodha"
            elif "avg. buy price" in first_line or "scrip" in first_line:
                broker = "upstox"
            else:
                broker = "groww"

        positions_data = parse_csv_portfolio(content, broker)
    except ValueError as e:
        raise HTTPException(400, str(e))

    if not positions_data:
        raise HTTPException(400, "No valid positions found in CSV. Check the file format.")

    imported = 0
    skipped  = 0
    errors   = []

    for pos_data in positions_data:
        symbol   = pos_data["symbol"]
        quantity = pos_data["quantity"]
        avg_cost = pos_data["avg_cost"]

        try:
            # Validate symbol exists on NSE
            quote = await get_live_quote(symbol)
            if quote["price"] == 0:
                errors.append(f"{symbol}: Not found on NSE (price=0)")
                skipped += 1
                continue

            # Upsert position
            existing = db.query(PositionModel).filter_by(symbol=symbol).first()
            if existing:
                # Merge with existing — average the cost
                total_qty  = existing.quantity + quantity
                new_avg    = ((existing.avg_cost * existing.quantity) + (avg_cost * quantity)) / total_qty
                existing.quantity   = total_qty
                existing.avg_cost   = round(new_avg, 2)
                existing.name       = pos_data.get("name") or quote["name"]
                existing.sector     = quote["sector"]
                existing.source     = broker
                existing.updated_at = datetime.utcnow()
            else:
                new_pos = PositionModel(
                    symbol   = symbol,
                    name     = pos_data.get("name") or quote["name"],
                    sector   = quote["sector"],
                    quantity = quantity,
                    avg_cost = avg_cost,
                    source   = broker,
                )
                db.add(new_pos)

            # Record import as trade entry
            trade = TradeModel(
                symbol     = symbol,
                trade_type = "BUY",
                quantity   = quantity,
                price      = avg_cost,
                total_value= round(avg_cost * quantity, 2),
                source     = f"{broker}_import",
                notes      = f"Imported from {broker.title()} CSV",
            )
            db.add(trade)
            imported += 1

        except Exception as e:
            errors.append(f"{symbol}: {str(e)}")
            skipped += 1

    db.commit()

    return {
        "status":    "success",
        "broker":    broker,
        "imported":  imported,
        "skipped":   skipped,
        "total":     len(positions_data),
        "errors":    errors,
        "message":   f"Successfully imported {imported} positions from {broker.title()}",
    }


@router.post("/add-position")
async def add_position(payload: dict, db: Session = Depends(get_db)):
    """
    Manually add a holding position.
    Use this to enter your Groww stocks manually if CSV doesn't work.
    
    Body: { symbol, quantity, avg_cost, name(optional) }
    """
    symbol   = str(payload.get("symbol", "")).upper().strip()
    quantity = int(payload.get("quantity", 0))
    avg_cost = float(payload.get("avg_cost", 0))

    if not symbol:   raise HTTPException(400, "Symbol required")
    if quantity <= 0: raise HTTPException(400, "Quantity must be positive")
    if avg_cost <= 0: raise HTTPException(400, "Average cost must be positive")

    # Validate and get live data
    quote = await get_live_quote(symbol)

    existing = db.query(PositionModel).filter_by(symbol=symbol).first()
    if existing:
        total_qty = existing.quantity + quantity
        new_avg   = ((existing.avg_cost * existing.quantity) + (avg_cost * quantity)) / total_qty
        existing.quantity   = total_qty
        existing.avg_cost   = round(new_avg, 2)
        existing.updated_at = datetime.utcnow()
        message = f"Updated {symbol}: now {total_qty} shares @ avg ₹{new_avg:.2f}"
    else:
        pos = PositionModel(
            symbol   = symbol,
            name     = payload.get("name") or quote["name"],
            sector   = quote["sector"],
            quantity = quantity,
            avg_cost = avg_cost,
            source   = "manual",
        )
        db.add(pos)
        message = f"Added {symbol}: {quantity} shares @ ₹{avg_cost}"

    # Record as trade
    trade = TradeModel(
        symbol=symbol, trade_type="BUY",
        quantity=quantity, price=avg_cost,
        total_value=round(avg_cost * quantity, 2),
        source="manual", notes=payload.get("notes", ""),
    )
    db.add(trade)
    db.commit()

    return {
        "status":        "success",
        "symbol":        symbol,
        "quantity":      quantity,
        "avg_cost":      avg_cost,
        "current_price": quote["price"],
        "message":       message,
    }


@router.post("/trade")
async def place_paper_trade(payload: dict, db: Session = Depends(get_db)):
    """
    Place a paper trade (virtual BUY or SELL).
    Uses virtual cash balance of ₹5,00,000.
    """
    symbol     = str(payload.get("symbol", "")).upper().strip()
    trade_type = str(payload.get("trade_type", "")).upper()
    quantity   = int(payload.get("quantity", 0))

    if not symbol:    raise HTTPException(400, "Symbol required")
    if trade_type not in ("BUY", "SELL"):
        raise HTTPException(400, "trade_type must be BUY or SELL")
    if quantity <= 0: raise HTTPException(400, "Quantity must be positive")

    quote = await get_live_quote(symbol)
    price = float(payload.get("price") or quote["price"])
    if price <= 0:    raise HTTPException(400, f"Cannot get price for {symbol}")

    total_value = round(price * quantity, 2)
    cash        = get_or_create_cash(db)

    if trade_type == "BUY":
        if cash.balance < total_value:
            raise HTTPException(400,
                f"Insufficient cash. Need ₹{total_value:,.2f}, have ₹{cash.balance:,.2f}")

        existing = db.query(PositionModel).filter_by(symbol=symbol).first()
        if existing:
            total_qty   = existing.quantity + quantity
            new_avg     = ((existing.avg_cost * existing.quantity) + (price * quantity)) / total_qty
            existing.quantity   = total_qty
            existing.avg_cost   = round(new_avg, 2)
            existing.updated_at = datetime.utcnow()
        else:
            db.add(PositionModel(
                symbol=symbol, name=quote["name"], sector=quote["sector"],
                quantity=quantity, avg_cost=round(price, 2),
                is_paper=True, source="paper",
            ))

        cash.balance   = round(cash.balance - total_value, 2)
        cash.updated_at = datetime.utcnow()

    else:  # SELL
        position = db.query(PositionModel).filter_by(symbol=symbol).first()
        if not position or position.quantity < quantity:
            have = position.quantity if position else 0
            raise HTTPException(400, f"Only {have} shares available to sell")

        position.quantity -= quantity
        position.updated_at = datetime.utcnow()
        cash.balance    = round(cash.balance + total_value, 2)
        cash.updated_at = datetime.utcnow()

    db.add(TradeModel(
        symbol=symbol, trade_type=trade_type, quantity=quantity,
        price=round(price, 2), total_value=total_value,
        is_paper=True, source="paper", notes=payload.get("notes", ""),
    ))
    db.commit()

    return {
        "status":      "success",
        "trade_type":  trade_type,
        "symbol":      symbol,
        "quantity":    quantity,
        "price":       round(price, 2),
        "total_value": total_value,
        "cash_balance":round(cash.balance, 2),
        "message":     f"{trade_type} {quantity} × {symbol} @ ₹{price:,.2f} = ₹{total_value:,.2f}",
    }


@router.get("/trades")
async def get_trades(symbol: str = None, limit: int = 100, db: Session = Depends(get_db)):
    """Get trade history."""
    q = db.query(TradeModel).order_by(TradeModel.created_at.desc())
    if symbol:
        q = q.filter_by(symbol=symbol.upper())
    trades = q.limit(limit).all()
    return [{
        "id": t.id, "symbol": t.symbol, "trade_type": t.trade_type,
        "quantity": t.quantity, "price": t.price, "total_value": t.total_value,
        "source": t.source, "notes": t.notes,
        "created_at": t.created_at.isoformat(),
    } for t in trades]


@router.get("/summary")
async def get_summary(db: Session = Depends(get_db)):
    """Fast portfolio summary without live prices."""
    positions = db.query(PositionModel).filter(PositionModel.quantity > 0).all()
    cash      = get_or_create_cash(db)
    return {
        "positions_count": len(positions),
        "symbols":         [p.symbol for p in positions],
        "total_invested":  round(sum(p.avg_cost * p.quantity for p in positions), 2),
        "cash_balance":    round(cash.balance, 2),
    }


@router.delete("/{symbol}")
async def close_position(symbol: str, db: Session = Depends(get_db)):
    """Sell all shares of a symbol at live price (paper trade)."""
    symbol   = symbol.upper()
    position = db.query(PositionModel).filter_by(symbol=symbol).first()
    if not position or position.quantity == 0:
        raise HTTPException(404, f"No open position for {symbol}")
    return await place_paper_trade({
        "symbol": symbol, "trade_type": "SELL",
        "quantity": position.quantity, "notes": "Position closed",
    }, db)


@router.delete("/position/{symbol}")
async def remove_position(symbol: str, db: Session = Depends(get_db)):
    """Remove a position entirely (for manual corrections)."""
    symbol   = symbol.upper()
    position = db.query(PositionModel).filter_by(symbol=symbol).first()
    if not position:
        raise HTTPException(404, f"No position for {symbol}")
    db.delete(position)
    db.commit()
    return {"status": "success", "message": f"{symbol} removed from portfolio"}


@router.post("/reset")
async def reset_portfolio(db: Session = Depends(get_db)):
    """Reset paper portfolio. Clears all positions and trades. Restores ₹5L cash."""
    db.query(PositionModel).delete()
    db.query(TradeModel).delete()
    cash          = get_or_create_cash(db)
    cash.balance  = 500000.0
    cash.updated_at = datetime.utcnow()
    db.commit()
    return {"status": "success", "message": "Portfolio reset to ₹5,00,000", "cash_balance": 500000.0}
