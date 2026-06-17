"""
ARGUS Chat Intelligence Router
==============================
Stock-market-specialised assistant endpoints.

The router builds a clean ARGUS context first, then uses Ollama/Qwen when it is
available locally. If Ollama, ChromaDB, or FinBERT are missing, responses still
work through deterministic ARGUS summaries and SQLite memory.
"""

from datetime import datetime
from pathlib import Path
import hashlib
import json
import re
import subprocess
import time
import uuid

import requests
from fastapi import APIRouter, Depends
from sqlalchemy import Column, String, DateTime, Text, Integer
from sqlalchemy.orm import Session

from core.config import settings
from core.database import Base, engine, get_db, WatchlistItem

router = APIRouter()

OLLAMA_URL = settings.OLLAMA_URL
CHAT_MODEL = settings.OLLAMA_CHAT_MODEL
EMBED_MODEL = settings.OLLAMA_EMBED_MODEL

RAG_COLLECTIONS = {
    "stock_database": "Stock Database",
    "technical_analysis": "Technical Analysis",
    "prediction_engine": "Prediction Engine",
    "news_database": "News Database",
    "portfolio_database": "Portfolio Database",
    "learning_database": "Learning Database",
    "chat_memory": "Chat Memory",
}

QUERY_CACHE_TTL = 45
INDEX_CACHE_TTL = 3600
_query_cache: dict[str, tuple[float, dict]] = {}
_indexed_doc_cache: dict[str, tuple[float, str]] = {}


class ChatHistoryModel(Base):
    __tablename__ = "chat_history"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    conversation_id = Column(String, index=True, default="default")
    role = Column(String, nullable=False)
    message = Column(Text, nullable=False)
    mode = Column(String, default="market")
    symbols = Column(Text, default="")
    topics = Column(Text, default="")
    sentiment = Column(String, default="NEUTRAL")
    created_at = Column(DateTime, default=datetime.utcnow)


class ConversationMemoryModel(Base):
    __tablename__ = "conversation_memory"
    id = Column(Integer, primary_key=True, autoincrement=True)
    conversation_id = Column(String, index=True, unique=True)
    last_symbol = Column(String, nullable=True)
    last_topic = Column(String, nullable=True)
    summary = Column(Text, default="")
    updated_at = Column(DateTime, default=datetime.utcnow)


class StockDiscussionModel(Base):
    __tablename__ = "stock_discussions"
    id = Column(Integer, primary_key=True, autoincrement=True)
    conversation_id = Column(String, index=True)
    symbol = Column(String, index=True)
    question = Column(Text)
    answer = Column(Text)
    sentiment = Column(String, default="NEUTRAL")
    created_at = Column(DateTime, default=datetime.utcnow)


Base.metadata.create_all(bind=engine)


LEARNING_TOPICS = {
    "rsi": {
        "title": "RSI",
        "definition": "RSI is a momentum oscillator from 0 to 100.",
        "purpose": "It helps identify momentum strength and overbought or oversold zones.",
        "interpretation": "Above 70 is often overbought; below 30 is often oversold; above 50 supports bullish momentum.",
        "example": "If RELIANCE has RSI 62 and price is above pivot, momentum is supportive but not yet overbought.",
        "mistakes": "Do not sell only because RSI is above 70 in a strong trend.",
        "usage": "Combine RSI with trend, volume, support, and resistance.",
    },
    "macd": {
        "title": "MACD",
        "definition": "MACD compares fast and slow moving averages to measure trend momentum.",
        "purpose": "It confirms momentum shifts and trend continuation.",
        "interpretation": "Positive histogram is bullish; negative histogram is bearish.",
        "example": "A MACD histogram turning positive near support can confirm a swing entry.",
        "mistakes": "MACD is lagging; avoid chasing after a large move.",
        "usage": "Use with price structure and volume confirmation.",
    },
    "roe": {
        "title": "ROE",
        "definition": "ROE measures profit generated on shareholder equity.",
        "purpose": "It indicates business quality and capital efficiency.",
        "interpretation": "Sustained ROE above 15% is generally strong, but sector context matters.",
        "example": "A company with ROE 25% and low debt usually has better compounding quality.",
        "mistakes": "High ROE caused by excessive leverage can be risky.",
        "usage": "Compare ROE with ROCE, debt/equity, margins, and growth.",
    },
    "pcr": {
        "title": "PCR",
        "definition": "Put-Call Ratio compares put open interest to call open interest.",
        "purpose": "It helps read options positioning and sentiment.",
        "interpretation": "Very high PCR can show fear; very low PCR can show greed or call dominance.",
        "example": "If PCR is below 0.9 with price strength, options context can support bullish bias.",
        "mistakes": "PCR should not be used alone without price and OI change.",
        "usage": "Use with max pain, OI build-up, and price trend.",
    },
    "options": {
        "title": "Options Trading",
        "definition": "Options are derivative contracts that give the right, not obligation, to buy or sell an asset at a strike price.",
        "purpose": "Traders use options for hedging, income, directional trades, and volatility strategies.",
        "interpretation": "Call buying is bullish, put buying is bearish, and option writing needs strict risk control.",
        "example": "A bullish trader may prefer a bull call spread instead of naked calls to cap risk.",
        "mistakes": "Ignoring expiry decay, implied volatility, and position sizing can destroy capital quickly.",
        "usage": "Use PCR, max pain, OI build-up, trend, and stop-loss rules together.",
    },
}

STOPWORDS = {
    "ANALYZE", "ANALYSE", "SHOULD", "TODAY", "CURRENT", "TREND", "COMPARE",
    "VERSUS", "VS", "BEST", "LONG", "TERM", "STOCK", "STOCKS", "BUY", "SELL",
    "HOLD", "INVEST", "INVESTMENT", "UNDERVALUED", "OVERVALUED", "EVALUATE",
    "EXPLAIN", "WHAT", "ABOUT", "EARLIER", "PREVIOUS", "PORTFOLIO", "REVIEW",
    "RISKY", "HOLDINGS", "RETURNS", "NIFTY", "SENSEX",
}

ALIASES = {
    "RELIANCE INDUSTRIES": "RELIANCE",
    "RELIANCE": "RELIANCE",
    "TATA CONSULTANCY SERVICES": "TCS",
    "TCS": "TCS",
    "INFOSYS": "INFY",
    "INFY": "INFY",
    "HDFC BANK": "HDFCBANK",
    "HDFC": "HDFCBANK",
    "HDFCBANK": "HDFCBANK",
    "ICICI BANK": "ICICIBANK",
    "STATE BANK": "SBIN",
    "SBI": "SBIN",
    "NIFTY": "^NSEI",
    "NIFTY 50": "^NSEI",
    "NIFTY50": "^NSEI",
    "SENSEX": "^BSESN",
    "BANK NIFTY": "^NSEBANK",
    "BANKNIFTY": "^NSEBANK",
    "WAAREE": "WAAREEENER",
    "WAAREE ENERGIES": "WAAREEENER",
    "WAREE": "WAAREEENER",
}


def _cache_get(key: str) -> dict | None:
    item = _query_cache.get(key)
    if not item:
        return None
    ts, payload = item
    if time.time() - ts > QUERY_CACHE_TTL:
        _query_cache.pop(key, None)
        return None
    return payload


def _cache_set(key: str, payload: dict) -> None:
    _query_cache[key] = (time.time(), payload)


def _intent_from_text(text: str, provided: str | None = None) -> dict:
    mode = _mode_from_text(text, provided)
    lower = text.lower()
    action = "general"
    if any(k in lower for k in ["buy", "sell", "hold", "should i", "entry", "stop loss"]):
        action = "trade_decision"
    elif any(k in lower for k in ["target", "prediction", "forecast", "probability"]):
        action = "prediction"
    elif any(k in lower for k in ["portfolio", "holding", "allocation", "diversification"]):
        action = "portfolio_review"
    elif any(k in lower for k in ["explain", "what is", "teach", "meaning"]):
        action = "learning"
    elif any(k in lower for k in ["news", "sentiment", "headline"]):
        action = "news"
    elif any(k in lower for k in ["fundamental", "valuation", "pe", "roe", "debt"]):
        action = "fundamental"
    return {"mode": mode, "action": action, "needs_stock": action in {"trade_decision", "prediction", "news", "fundamental"}}


def _normalise_text(value: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9.%-]+", value.lower()) if len(w) > 1}


def _known_symbols(db: Session | None = None) -> set[str]:
    symbols = set(ALIASES.values())
    try:
        from routers.market import NSE_SYMBOLS
        symbols.update(item["symbol"].upper() for item in NSE_SYMBOLS)
    except Exception:
        pass
    if db is not None:
        try:
            symbols.update(row.symbol.upper() for row in db.query(WatchlistItem).all())
        except Exception:
            pass
    return symbols


def _symbols_from_text(text: str, db: Session | None = None) -> list[str]:
    upper = text.upper()
    matches: list[tuple[int, str]] = []
    for alias, symbol in ALIASES.items():
        match = re.search(rf"\b{re.escape(alias)}\b", upper)
        if match:
            matches.append((match.start(), symbol))

    known = _known_symbols(db)
    for match in re.finditer(r"\b[A-Z][A-Z0-9.-]{1,20}\b", upper):
        token = match.group(0)
        clean = token.replace(".NS", "").replace(".BO", "")
        if token in STOPWORDS or clean in STOPWORDS:
            continue
        if token in known:
            matches.append((match.start(), token))
        elif clean in known:
            matches.append((match.start(), clean))

    found: list[str] = []
    for _, symbol in sorted(matches, key=lambda x: x[0]):
        if symbol not in found:
            found.append(symbol)
    return found[:4]


def _mode_from_text(text: str, provided: str | None) -> str:
    if provided in {"market", "investment", "portfolio", "learning"}:
        return provided
    t = text.lower()
    if any(k in t for k in ["portfolio", "holding", "diversification", "returns", "hurting"]):
        return "portfolio"
    if any(k in t for k in ["explain", "what is", "teach", "meaning", "options trading"]):
        return "learning"
    if any(k in t for k in ["long term", "5 year", "investment", "undervalued", "compare", "valuation"]):
        return "investment"
    return "market"


def _topics_from_text(text: str) -> list[str]:
    lower = text.lower()
    return [topic for topic in LEARNING_TOPICS if topic in lower]


def _get_memory(db: Session, conversation_id: str) -> ConversationMemoryModel:
    mem = db.query(ConversationMemoryModel).filter_by(conversation_id=conversation_id).first()
    if not mem:
        mem = ConversationMemoryModel(conversation_id=conversation_id)
        db.add(mem)
        db.commit()
        db.refresh(mem)
    return mem


def _save_message(db: Session, conversation_id: str, role: str, message: str, mode: str, symbols: list[str], topics: list[str], sentiment: str = "NEUTRAL"):
    db.add(ChatHistoryModel(
        conversation_id=conversation_id,
        role=role,
        message=message,
        mode=mode,
        symbols=",".join(symbols),
        topics=",".join(topics),
        sentiment=sentiment,
    ))
    db.commit()


def _recent_history(db: Session, conversation_id: str, limit: int = 8) -> list[dict]:
    rows = (
        db.query(ChatHistoryModel)
        .filter_by(conversation_id=conversation_id)
        .order_by(ChatHistoryModel.created_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {"role": r.role, "content": r.message, "symbols": r.symbols, "topics": r.topics}
        for r in reversed(rows)
    ]


def _ollama_status() -> dict:
    try:
        r = requests.get(f"{OLLAMA_URL}/api/tags", timeout=1.5)
        if r.status_code != 200:
            return {"available": False, "models": [], "qwen_available": False, "embed_available": False}
        models = [m.get("name") for m in r.json().get("models", [])]
        return {
            "available": True,
            "models": models,
            "qwen_available": any(CHAT_MODEL in str(m) for m in models),
            "embed_available": any(EMBED_MODEL in str(m) for m in models),
        }
    except Exception:
        return {"available": False, "models": [], "qwen_available": False, "embed_available": False}


def _try_pull_ollama_model(model: str) -> bool:
    """Best-effort automatic model pull. Returns quickly if Ollama is unavailable."""
    try:
        requests.post(f"{OLLAMA_URL}/api/pull", json={"name": model, "stream": False}, timeout=3)
        return True
    except Exception:
        try:
            subprocess.Popen(["ollama", "pull", model], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True
        except Exception:
            return False


def _ollama_generate(prompt: str) -> str | None:
    status = _ollama_status()
    if not status.get("available"):
        return None
    if not status.get("qwen_available"):
        _try_pull_ollama_model(CHAT_MODEL)
        return None
    try:
        r = requests.post(
            f"{OLLAMA_URL}/api/generate",
            json={
                "model": CHAT_MODEL,
                "prompt": prompt,
                "stream": False,
                "options": {"temperature": 0.2, "num_ctx": 3072, "num_predict": 300},
            },
            timeout=18,
        )
        if r.status_code == 200:
            text = (r.json().get("response") or "").strip()
            return text or None
    except Exception:
        return None
    return None


def _ollama_embed(text: str) -> list[float] | None:
    status = _ollama_status()
    if not status.get("available"):
        return None
    if not status.get("embed_available"):
        _try_pull_ollama_model(EMBED_MODEL)
        return None
    try:
        r = requests.post(f"{OLLAMA_URL}/api/embeddings", json={"model": EMBED_MODEL, "prompt": text[:4000]}, timeout=5)
        if r.status_code == 200:
            emb = r.json().get("embedding")
            return emb if isinstance(emb, list) else None
    except Exception:
        return None
    return None


def _chromadb_client():
    try:
        import chromadb
        db_path = Path(__file__).resolve().parents[1] / "chroma_db"
        return chromadb.PersistentClient(path=str(db_path))
    except Exception:
        return None


def _rag_status() -> dict:
    client = _chromadb_client()
    ollama = _ollama_status()
    collections = []
    if client:
        try:
            collections = [c.name for c in client.list_collections()]
        except Exception:
            collections = []
    return {
        "available": bool(client and ollama.get("embed_available")),
        "provider": "ChromaDB + Ollama nomic-embed-text" if client else "SQLite fallback memory",
        "embed_model": EMBED_MODEL,
        "chroma_installed": bool(client),
        "embed_available": bool(ollama.get("embed_available")),
        "collections": collections,
        "target_collections": list(RAG_COLLECTIONS),
    }


def _collection_name(name: str) -> str:
    return name if name in RAG_COLLECTIONS else "chat_memory"


def _rag_add(text: str, metadata: dict, collection_name: str = "chat_memory"):
    client = _chromadb_client()
    emb = _ollama_embed(text)
    if not client or not emb:
        return
    try:
        collection_key = _collection_name(collection_name)
        collection = client.get_or_create_collection(f"argus_{collection_key}")
        source_id = metadata.get("source_id") or hashlib.sha1(text.encode()).hexdigest()
        doc_id = hashlib.sha1(f"{collection_key}-{source_id}".encode()).hexdigest()
        metadata = {**metadata, "collection": collection_key, "updated_at": datetime.utcnow().isoformat()}
        collection.upsert(ids=[doc_id], documents=[text[:4000]], embeddings=[emb], metadatas=[metadata])
    except Exception:
        pass


def _rag_query(text: str, db: Session, conversation_id: str, limit: int = 4) -> list[str]:
    client = _chromadb_client()
    emb = _ollama_embed(text)
    if client and emb:
        try:
            collection = client.get_or_create_collection("argus_chat_memory")
            result = collection.query(query_embeddings=[emb], n_results=limit, where={"conversation_id": conversation_id})
            docs = result.get("documents", [[]])[0]
            return [d for d in docs if d]
        except Exception:
            pass

    rows = (
        db.query(StockDiscussionModel)
        .filter_by(conversation_id=conversation_id)
        .order_by(StockDiscussionModel.created_at.desc())
        .limit(limit)
        .all()
    )
    return [f"{r.symbol}: {r.question} -> {r.answer[:500]}" for r in rows]


def _vector_search_collections(query: str, collections: list[str], limit: int = 4) -> list[dict]:
    client = _chromadb_client()
    emb = _ollama_embed(query)
    if not client or not emb:
        return []
    hits: list[dict] = []
    for collection_key in collections:
        try:
            collection = client.get_or_create_collection(f"argus_{_collection_name(collection_key)}")
            result = collection.query(query_embeddings=[emb], n_results=limit)
            docs = result.get("documents", [[]])[0]
            metas = result.get("metadatas", [[]])[0]
            distances = result.get("distances", [[]])[0]
            for doc, meta, distance in zip(docs, metas, distances):
                if doc:
                    hits.append({
                        "collection": collection_key,
                        "text": doc,
                        "metadata": meta or {},
                        "score": round(max(0.0, 1.0 - float(distance or 0)), 4),
                        "method": "semantic",
                    })
        except Exception:
            continue
    hits.sort(key=lambda x: x["score"], reverse=True)
    return hits[:limit * max(1, len(collections))]


def _keyword_search(query: str, docs: list[dict], limit: int = 10) -> list[dict]:
    qwords = _normalise_text(query)
    hits = []
    for doc in docs:
        text = doc.get("text", "")
        words = _normalise_text(text)
        overlap = len(qwords & words)
        if overlap:
            hits.append({**doc, "score": round(overlap / max(len(qwords), 1), 4), "method": "keyword"})
    hits.sort(key=lambda x: x["score"], reverse=True)
    return hits[:limit]


async def _stock_context(symbol: str) -> dict:
    symbol = symbol.upper().strip()
    context = {"symbol": symbol, "available": False}
    try:
        from routers.market import get_quote
        quote = await get_quote(symbol)
        context["quote"] = quote.model_dump() if hasattr(quote, "model_dump") else quote.dict()
        context["available"] = True
    except Exception as e:
        context["quote_error"] = str(e)
    try:
        from routers.ai import get_signals, predict, get_options_context
        context["signals"] = await get_signals(symbol)
        context["prediction"] = await predict(symbol, "30D")
        context["oi"] = await get_options_context(symbol)
    except Exception as e:
        context["technical_error"] = str(e)
    try:
        from routers.fundamental import get_fundamental
        context["fundamental"] = await get_fundamental(symbol)
    except Exception as e:
        context["fundamental_error"] = str(e)
    try:
        from services.news_service import get_sentiment_for_symbol
        context["news_sentiment"] = get_sentiment_for_symbol(symbol)
    except Exception as e:
        context["news_error"] = str(e)
    return context


async def _market_context() -> dict:
    result = {}
    try:
        from routers.ai import get_sentiment
        result["sentiment"] = await get_sentiment()
    except Exception:
        result["sentiment"] = None
    return result


async def _portfolio_context(db: Session) -> dict:
    try:
        from routers.portfolio import get_portfolio
        return await get_portfolio(db)
    except Exception as e:
        return {"error": str(e), "positions": []}


def _alerts_context(db: Session, symbols: list[str] | None = None) -> list[dict]:
    try:
        from routers.alerts import AlertModel
        q = db.query(AlertModel).order_by(AlertModel.created_at.desc())
        if symbols:
            q = q.filter(AlertModel.symbol.in_(symbols))
        rows = q.limit(8).all()
        return [
            {
                "symbol": a.symbol,
                "condition": a.condition,
                "active": a.is_active,
                "triggered_at": a.triggered_at.isoformat() if a.triggered_at else None,
            }
            for a in rows
        ]
    except Exception:
        return []


def _watchlist_context(db: Session) -> list[str]:
    try:
        return [w.symbol for w in db.query(WatchlistItem).order_by(WatchlistItem.added_at.asc()).limit(30).all()]
    except Exception:
        return []


def _stock_summary(ctx: dict) -> str:
    symbol = ctx["symbol"]
    if not ctx.get("available"):
        return f"{symbol}: Data unavailable. Quote error: {ctx.get('quote_error', 'unknown')}"
    q = ctx.get("quote", {})
    sig = ctx.get("signals", {})
    pred = ctx.get("prediction", {})
    fund = ctx.get("fundamental", {})
    news = ctx.get("news_sentiment", {})
    oi = ctx.get("oi", {})
    signals = sig.get("signals", [])
    buys = sum(1 for s in signals if s.get("signal") == "BUY")
    sells = sum(1 for s in signals if s.get("signal") == "SELL")
    return (
        f"{symbol} context:\n"
        f"- Current Price: Rs {q.get('price', 0):,.2f}; day change {q.get('change_percent', 0):+.2f}%.\n"
        f"- Technical View: {buys} BUY / {sells} SELL signals; RSI {sig.get('rsi', 'NA')}; "
        f"EMA20 {sig.get('ema20', 'NA')}; EMA50 {sig.get('ema50', 'NA')}.\n"
        f"- Support: Rs {sig.get('s1', 0):,.2f}, Rs {sig.get('s2', 0):,.2f}; "
        f"Resistance: Rs {sig.get('r1', 0):,.2f}, Rs {sig.get('r2', 0):,.2f}.\n"
        f"- AI Prediction: {pred.get('trend', 'Unavailable')} at {pred.get('confidence', 0)}% confidence; "
        f"target Rs {pred.get('target_price', q.get('price', 0)):,.2f}.\n"
        f"- Fundamental View: PE {fund.get('pe', 'NA')}, PB {fund.get('pb', 'NA')}, ROE {fund.get('roe', 'NA')}%, "
        f"Debt/Equity {fund.get('debt_to_equity', 'NA')}.\n"
        f"- News Sentiment: {news.get('label', 'NEUTRAL')} from {news.get('article_count', 0)} articles.\n"
        f"- F&O Context: PCR {oi.get('pcr', 'NA')}, Max Pain {oi.get('max_pain', 'NA')}, OI signal {oi.get('oi_signal', 'NA')}."
    )


def _doc(collection: str, title: str, text: str, metadata: dict | None = None) -> dict:
    return {
        "collection": _collection_name(collection),
        "title": title,
        "text": text,
        "metadata": metadata or {},
        "score": 1.0,
        "method": "live_argus",
    }


def _stock_docs(ctx: dict) -> list[dict]:
    if not ctx.get("available"):
        return [_doc("stock_database", f"{ctx.get('symbol')} unavailable", _stock_summary(ctx), {"symbol": ctx.get("symbol")})]
    symbol = ctx["symbol"]
    q = ctx.get("quote", {})
    sig = ctx.get("signals", {})
    pred = ctx.get("prediction", {})
    fund = ctx.get("fundamental", {})
    news = ctx.get("news_sentiment", {})
    oi = ctx.get("oi", {})
    signals = sig.get("signals", [])
    signal_text = "; ".join(f"{s.get('indicator')}: {s.get('signal')} strength {s.get('strength')}" for s in signals[:12])
    docs = [
        _doc(
            "stock_database",
            f"{symbol} stock database",
            (
                f"Symbol: {symbol}. Company: {q.get('name')}. Sector: {q.get('sector')}. "
                f"Current Price: Rs {q.get('price')}. Day Change: {q.get('change_percent')}%. "
                f"Market Cap: {q.get('market_cap')}. PE: {q.get('pe')}. "
                f"52W High: {q.get('high_52w')}. 52W Low: {q.get('low_52w')}."
            ),
            {"symbol": symbol, "source": "market_quote"},
        ),
        _doc(
            "technical_analysis",
            f"{symbol} technical analysis",
            (
                f"Symbol: {symbol}. RSI: {sig.get('rsi')}. MACD: {sig.get('macd')}. "
                f"EMA20: {sig.get('ema20')}. EMA50: {sig.get('ema50')}. "
                f"Support: {sig.get('s1')}, {sig.get('s2')}. Resistance: {sig.get('r1')}, {sig.get('r2')}. "
                f"Pivot: {sig.get('pivot')}. Technical Signals: {signal_text}."
            ),
            {"symbol": symbol, "source": "technical_indicators"},
        ),
        _doc(
            "prediction_engine",
            f"{symbol} prediction engine",
            (
                f"Symbol: {symbol}. Prediction: {pred.get('trend') or pred.get('signal')}. "
                f"Target Price: Rs {pred.get('target_price')}. Confidence: {pred.get('confidence')}%. "
                f"Probability: {pred.get('probability') or pred.get('p_bullish')}. "
                f"Horizon: {pred.get('horizon') or pred.get('horizon_key')}. "
                f"Recommendation: {pred.get('recommendation')}. Key Signal: {pred.get('key_signal')}."
            ),
            {"symbol": symbol, "source": "prediction_engine"},
        ),
        _doc(
            "stock_database",
            f"{symbol} fundamentals",
            (
                f"Symbol: {symbol}. PE: {fund.get('pe')}. PB: {fund.get('pb')}. ROE: {fund.get('roe')}%. "
                f"ROCE: {fund.get('roce')}%. Debt/Equity: {fund.get('debt_to_equity')}. "
                f"Revenue TTM: {fund.get('revenue_ttm')}. Profit Margin: {fund.get('profit_margin')}%. "
                f"Undervalued vs sector: {fund.get('is_undervalued')}."
            ),
            {"symbol": symbol, "source": "fundamentals"},
        ),
        _doc(
            "news_database",
            f"{symbol} news sentiment",
            (
                f"Symbol: {symbol}. News Sentiment: {news.get('label', 'NEUTRAL')}. "
                f"Score: {news.get('score')}. Articles: {news.get('article_count')}. "
                f"Latest news context should be fetched from ARGUS news services only."
            ),
            {"symbol": symbol, "source": "news_sentiment"},
        ),
        _doc(
            "technical_analysis",
            f"{symbol} options context",
            (
                f"Symbol: {symbol}. PCR: {oi.get('pcr')}. PCR Signal: {oi.get('pcr_signal')}. "
                f"Max Pain: {oi.get('max_pain')}. OI Signal: {oi.get('oi_signal')}. "
                f"OI Buildup: {oi.get('oi_buildup')}. Data Available: {oi.get('data_available')}."
            ),
            {"symbol": symbol, "source": "options_chain"},
        ),
    ]
    return docs


def _learning_docs(topics: list[str]) -> list[dict]:
    selected = topics or list(LEARNING_TOPICS)
    docs = []
    for key in selected:
        data = LEARNING_TOPICS.get(key)
        if not data:
            continue
        docs.append(_doc(
            "learning_database",
            data["title"],
            (
                f"Topic: {data['title']}. Definition: {data['definition']} "
                f"Purpose: {data['purpose']} Interpretation: {data['interpretation']} "
                f"Example: {data['example']} Mistakes: {data['mistakes']} Usage: {data['usage']}"
            ),
            {"topic": key, "source": "learning_database"},
        ))
    return docs


def _portfolio_docs(portfolio: dict) -> list[dict]:
    positions = portfolio.get("positions", [])
    docs = [
        _doc(
            "portfolio_database",
            "Portfolio summary",
            (
                f"Portfolio current value: Rs {portfolio.get('current_value', 0)}. "
                f"Total invested: Rs {portfolio.get('total_invested', 0)}. "
                f"Total P&L: Rs {portfolio.get('total_pnl', 0)} ({portfolio.get('total_pnl_percent', 0)}%). "
                f"Cash balance: Rs {portfolio.get('cash_balance', 0)}. Holdings count: {len(positions)}."
            ),
            {"source": "portfolio_summary"},
        )
    ]
    for p in positions[:25]:
        docs.append(_doc(
            "portfolio_database",
            f"{p.get('symbol')} holding",
            (
                f"Holding: {p.get('symbol')}. Name: {p.get('name')}. Sector: {p.get('sector')}. "
                f"Quantity: {p.get('quantity')}. Average Cost: Rs {p.get('avg_cost')}. "
                f"Current Price: Rs {p.get('current_price')}. Current Value: Rs {p.get('current_value')}. "
                f"P&L: Rs {p.get('pnl')} ({p.get('pnl_percent')}%). Allocation source: ARGUS portfolio database."
            ),
            {"symbol": p.get("symbol"), "source": "portfolio_holding"},
        ))
    return docs


def _index_rag_docs(docs: list[dict]) -> None:
    for doc in docs:
        source_id = f"{doc['collection']}:{doc.get('title')}:{doc.get('metadata', {}).get('symbol', '')}:{doc.get('metadata', {}).get('topic', '')}"
        text_hash = hashlib.sha1(doc["text"].encode()).hexdigest()
        cached = _indexed_doc_cache.get(source_id)
        if cached and cached[1] == text_hash and time.time() - cached[0] < INDEX_CACHE_TTL:
            continue
        _rag_add(doc["text"], {**doc.get("metadata", {}), "source_id": source_id, "title": doc.get("title")}, doc["collection"])
        _indexed_doc_cache[source_id] = (time.time(), text_hash)


def _hybrid_retrieve(query: str, live_docs: list[dict], collections: list[str], limit: int = 12) -> list[dict]:
    keyword = _keyword_search(query, live_docs, limit=limit)
    semantic = _vector_search_collections(query, collections, limit=3)
    merged: list[dict] = []
    seen: set[str] = set()
    for item in [*keyword, *live_docs, *semantic]:
        key = hashlib.sha1(f"{item.get('collection')}:{item.get('text','')[:220]}".encode()).hexdigest()
        if key in seen:
            continue
        seen.add(key)
        merged.append(item)
    merged.sort(key=lambda x: (0 if x.get("method") == "live_argus" else 1, -float(x.get("score", 0))))
    return merged[:limit]


def _reasoning_context(ctx: dict, docs: list[dict]) -> dict:
    stock = (ctx.get("stocks") or [{}])[0] if ctx.get("stocks") else {}
    sig = stock.get("signals", {})
    pred = stock.get("prediction", {})
    news = stock.get("news_sentiment", {})
    signals = sig.get("signals", [])
    buys = sum(1 for s in signals if s.get("signal") == "BUY")
    sells = sum(1 for s in signals if s.get("signal") == "SELL")
    trend = "Bullish" if buys > sells else "Bearish" if sells > buys else "Neutral"
    prediction_signal = pred.get("trend") or pred.get("signal") or "Unavailable"
    confidence = pred.get("confidence") or (70 if trend != "Neutral" else 52)
    return {
        "trend": trend,
        "technical_buy_count": buys,
        "technical_sell_count": sells,
        "prediction": prediction_signal,
        "prediction_confidence": confidence,
        "news": news.get("label", "NEUTRAL"),
        "retrieved_documents": len(docs),
        "source_collections": sorted(set(d.get("collection") for d in docs if d.get("collection"))),
    }


def _format_stock_analysis(ctx: dict) -> str:
    summary = _stock_summary(ctx)
    if not ctx.get("available"):
        return summary
    sig = ctx.get("signals", {})
    pred = ctx.get("prediction", {})
    signals = sig.get("signals", [])
    buys = sum(1 for s in signals if s.get("signal") == "BUY")
    sells = sum(1 for s in signals if s.get("signal") == "SELL")
    trend = "Bullish" if buys > sells else "Bearish" if sells > buys else "Neutral"
    verdict = "BUY bias" if buys > sells and str(pred.get("trend", "")).endswith("BUY") else "SELL/avoid bias" if sells > buys else "HOLD / wait"
    return (
        f"**{ctx['symbol']} Market Intelligence**\n\n"
        f"{summary}\n\n"
        f"Trend: {trend}\n"
        f"Risks: Check broader market direction, liquidity, news shock risk, and resistance rejection. No returns are guaranteed.\n\n"
        f"Verdict: **{verdict}** with {pred.get('confidence', 0)}% model confidence."
    )


def _format_learning(topic: str) -> str:
    data = LEARNING_TOPICS.get(topic)
    if not data:
        return "Data unavailable for that learning topic. Try RSI, MACD, ROE, PCR, or options trading."
    return (
        f"**{data['title']} Explained**\n\n"
        f"Definition: {data['definition']}\n\n"
        f"Purpose: {data['purpose']}\n\n"
        f"Interpretation: {data['interpretation']}\n\n"
        f"Real Example: {data['example']}\n\n"
        f"Common Mistakes: {data['mistakes']}\n\n"
        f"Practical Usage: {data['usage']}"
    )


def _format_portfolio_review(portfolio: dict) -> str:
    positions = portfolio.get("positions", [])
    if not positions:
        return "Portfolio data unavailable or empty. Import holdings or add manual positions to get a portfolio review."
    winners = sorted(positions, key=lambda p: p.get("pnl_percent", 0), reverse=True)[:3]
    losers = sorted(positions, key=lambda p: p.get("pnl_percent", 0))[:3]
    sectors = {}
    for p in positions:
        sectors[p.get("sector") or "Unknown"] = sectors.get(p.get("sector") or "Unknown", 0) + p.get("current_value", 0)
    total = max(portfolio.get("current_value", 0), 1)
    top_sector, top_val = max(sectors.items(), key=lambda x: x[1])
    concentration = top_val / total * 100
    risk_score = min(100, max(20, concentration + len(losers) * 8))
    diversification = max(0, 100 - concentration)
    score = round((100 - risk_score) * 0.45 + diversification * 0.35 + max(portfolio.get("total_pnl_percent", 0), 0) * 0.8, 1)
    winner_text = ", ".join(f"{p['symbol']} ({p.get('pnl_percent', 0):+.1f}%)" for p in winners) or "None"
    loser_text = ", ".join(f"{p['symbol']} ({p.get('pnl_percent', 0):+.1f}%)" for p in losers) or "None"
    actions = [
        "Trim concentration if one sector exceeds 35% of portfolio value.",
        "Review stop-loss or thesis for holdings with persistent underperformance.",
        "Keep cash available for high-conviction entries instead of averaging blindly.",
    ]
    return (
        f"**Portfolio Review**\n\n"
        f"Portfolio Score: {score}/100\n"
        f"Risk Score: {risk_score:.1f}/100\n"
        f"Diversification Score: {diversification:.1f}/100\n"
        f"Total P&L: Rs {portfolio.get('total_pnl', 0):,.2f} ({portfolio.get('total_pnl_percent', 0):+.2f}%)\n\n"
        f"Top Winners: {winner_text}\n"
        f"Top Losers: {loser_text}\n"
        f"Sector Concentration: {top_sector} at {concentration:.1f}%.\n\n"
        f"Suggested Actions:\n" + "\n".join(f"- {a}" for a in actions)
    )


def _portfolio_summary(portfolio: dict) -> str:
    positions = portfolio.get("positions", [])
    if not positions:
        return "Portfolio: no holdings available."
    return _format_portfolio_review(portfolio).replace("**Portfolio Review**\n\n", "")


def _collections_for_intent(intent: dict, mode: str, symbols: list[str], topics: list[str]) -> list[str]:
    collections = {"chat_memory"}
    action = intent.get("action")
    if symbols or action in {"trade_decision", "prediction", "news", "fundamental"}:
        collections.update({"stock_database", "technical_analysis", "prediction_engine", "news_database"})
    if mode == "portfolio" or action == "portfolio_review":
        collections.add("portfolio_database")
    if mode == "learning" or topics or action == "learning":
        collections.add("learning_database")
    if not collections - {"chat_memory"}:
        collections.update({"stock_database", "news_database", "learning_database"})
    return sorted(collections)


def _docs_as_context(docs: list[dict], limit: int = 12) -> str:
    lines = []
    for doc in docs[:limit]:
        label = RAG_COLLECTIONS.get(doc.get("collection"), doc.get("collection", "ARGUS"))
        title = doc.get("title") or doc.get("metadata", {}).get("title") or label
        lines.append(f"[{label}] {title}: {doc.get('text', '')[:900]}")
    return "\n".join(lines)


def _build_prompt(
    message: str,
    mode: str,
    symbols: list[str],
    context: dict,
    memory_docs: list[str],
    history: list[dict],
    retrieved_docs: list[dict],
    reasoning: dict,
    intent: dict,
) -> str:
    rules = (
        "You are ARGUS Financial Intelligence for Indian markets.\n"
        "Use only the supplied ARGUS RAG context as the source of truth.\n"
        "Do not use unstated internal knowledge for live prices, indicators, predictions, fundamentals, news, or portfolio values.\n"
        "If a requested datapoint is not present in context, say it is unavailable.\n"
        "Never fabricate news headlines, target prices, fundamentals, or holdings.\n"
        "Never guarantee returns. Always include risk-aware reasoning.\n"
        "Keep the answer concise, stock-specific, and actionable.\n"
    )
    sections = [
        rules,
        f"Intent: {json.dumps(intent, default=str)}",
        f"Mode: {mode}",
        f"User question: {message}",
        "ARGUS reasoning context:\n" + json.dumps(reasoning, default=str),
    ]
    if symbols:
        sections.append(f"Symbols mentioned: {', '.join(symbols)}")
    if history:
        h = "\n".join(f"- {x['role']}: {x['content'][:220]}" for x in history[-6:])
        sections.append(f"Recent conversation:\n{h}")
    if memory_docs:
        sections.append("Relevant memory:\n" + "\n".join(f"- {doc[:650]}" for doc in memory_docs))
    if retrieved_docs:
        sections.append("Retrieved ARGUS RAG context:\n" + _docs_as_context(retrieved_docs))
    if context.get("market"):
        sections.append(f"Market Sentiment:\n{json.dumps(context['market'], default=str)}")
    if context.get("watchlist"):
        sections.append("Watchlist: " + ", ".join(context["watchlist"]))
    if context.get("alerts"):
        sections.append("Recent Alerts:\n" + json.dumps(context["alerts"], default=str))
    if context.get("portfolio_summary"):
        sections.append("Portfolio Context:\n" + context["portfolio_summary"])
    if context.get("stocks"):
        sections.append("Stock Context:\n" + "\n\n".join(_stock_summary(s) for s in context["stocks"]))
    if mode == "learning" and context.get("learning"):
        sections.append("Learning Template:\n" + context["learning"])
    sections.append(
        "Return the answer now. End with Confidence and Sources Used. "
        "Sources Used must only name collections present in the retrieved ARGUS context."
    )
    return "\n\n".join(sections)


async def _build_context(message: str, mode: str, symbols: list[str], topics: list[str], db: Session) -> dict:
    ctx: dict = {
        "watchlist": _watchlist_context(db),
        "alerts": _alerts_context(db, symbols),
        "stocks": [],
        "rag_live_docs": [],
    }
    ctx["market"] = await _market_context()
    if symbols:
        for sym in symbols[:2]:
            stock = await _stock_context(sym)
            ctx["stocks"].append(stock)
            ctx["rag_live_docs"].extend(_stock_docs(stock))
    if mode == "portfolio":
        portfolio = await _portfolio_context(db)
        ctx["portfolio"] = portfolio
        ctx["portfolio_summary"] = _portfolio_summary(portfolio)
        ctx["rag_live_docs"].extend(_portfolio_docs(portfolio))
    if mode == "learning" or topics:
        ctx["learning"] = _format_learning(topics[0] if topics else "rsi")
        ctx["rag_live_docs"].extend(_learning_docs(topics))
    if ctx.get("market"):
        ctx["rag_live_docs"].append(_doc("news_database", "Market sentiment", json.dumps(ctx["market"], default=str), {"source": "market_sentiment"}))
    if ctx.get("alerts"):
        ctx["rag_live_docs"].append(_doc("portfolio_database", "Recent alerts", json.dumps(ctx["alerts"], default=str), {"source": "alerts"}))
    if ctx.get("watchlist"):
        ctx["rag_live_docs"].append(_doc("portfolio_database", "Watchlist", ", ".join(ctx["watchlist"]), {"source": "watchlist"}))
    return ctx


def _fallback_reply(mode: str, symbols: list[str], topics: list[str], ctx: dict) -> str:
    if mode == "learning" or topics:
        return ctx.get("learning") or _format_learning(topics[0] if topics else "rsi")
    if mode == "portfolio":
        return ctx.get("portfolio_summary") and f"**Portfolio Review**\n\n{ctx['portfolio_summary']}" or "Portfolio data unavailable."
    if symbols and ctx.get("stocks"):
        return _format_stock_analysis(ctx["stocks"][0])
    sentiment = ((ctx.get("market") or {}).get("sentiment") or {})
    return (
        "**Market Analyst Mode**\n\n"
        f"Market sentiment is {sentiment.get('label', 'NEUTRAL')} with score {sentiment.get('overall', 50)}/100.\n\n"
        "Ask me to analyze a symbol such as RELIANCE, TCS, INFY, HDFCBANK, or ask for a portfolio review."
    )


def _currency_numbers(text: str) -> list[float]:
    values = []
    for raw in re.findall(r"(?:Rs\.?|INR|₹)\s*([0-9][0-9,]*(?:\.\d+)?)", text, flags=re.IGNORECASE):
        try:
            values.append(float(raw.replace(",", "")))
        except Exception:
            continue
    return values


def _validate_response(reply: str, symbols: list[str], ctx: dict, docs: list[dict], db: Session | None = None) -> dict:
    issues = []
    upper_reply = reply.upper()
    allowed_symbols = set(symbols)
    allowed_symbols.update({"NIFTY", "SENSEX", "^NSEI", "^BSESN", "^NSEBANK"})

    if symbols and not any(sym in upper_reply for sym in symbols):
        issues.append("missing_requested_symbol")

    known = _known_symbols(db)
    mentioned_symbols = set()
    for token in re.findall(r"\b[A-Z][A-Z0-9.-]{1,20}\b", upper_reply):
        clean = token.replace(".NS", "").replace(".BO", "")
        if clean in known:
            mentioned_symbols.add(clean)
    wrong_symbols = sorted(sym for sym in mentioned_symbols if sym not in allowed_symbols)
    if symbols and wrong_symbols:
        issues.append(f"unrequested_symbol:{','.join(wrong_symbols[:4])}")

    context_text = "\n".join([d.get("text", "") for d in docs] + [_stock_summary(s) for s in ctx.get("stocks", [])])
    allowed_prices = _currency_numbers(context_text)
    reply_prices = _currency_numbers(reply)
    if allowed_prices and reply_prices:
        for price in reply_prices:
            if not any(abs(price - allowed) <= max(2.0, allowed * 0.015) for allowed in allowed_prices):
                issues.append(f"unverified_price:{price:g}")
                break

    return {"ok": not issues, "issues": issues}


def _grounding_summary(docs: list[dict], reasoning: dict) -> tuple[int, list[str]]:
    collections = [c for c in reasoning.get("source_collections", []) if c]
    if not collections:
        collections = sorted(set(d.get("collection") for d in docs if d.get("collection")))
    labels = [RAG_COLLECTIONS.get(c, c) for c in collections]
    raw_confidence = reasoning.get("prediction_confidence")
    try:
        confidence = int(float(raw_confidence))
    except Exception:
        confidence = min(88, 58 + len(labels) * 5)
    confidence = max(35, min(95, confidence))
    return confidence, labels


def _append_grounding(reply: str, docs: list[dict], reasoning: dict, validation: dict) -> str:
    confidence, labels = _grounding_summary(docs, reasoning)
    source_lines = "\n".join(f"- {label}" for label in labels) or "- ARGUS context"
    grounding = (
        f"\n\nConfidence: {confidence}%\n\n"
        f"Sources Used:\n{source_lines}\n\n"
        f"Validation: {'Passed' if validation.get('ok') else 'Repaired with ARGUS fallback'}"
    )
    if "Sources Used:" in reply and "Confidence:" in reply:
        return reply
    return reply.rstrip() + grounding


@router.post("/query")
async def chat_query(payload: dict, db: Session = Depends(get_db)):
    message = str(payload.get("message", "")).strip()
    if not message:
        return {"reply": "Please enter a question.", "source": "validation"}

    conversation_id = str(payload.get("conversation_id") or "default")
    intent = _intent_from_text(message, payload.get("mode"))
    mode = intent["mode"]
    mem = _get_memory(db, conversation_id)
    symbols = _symbols_from_text(message, db)
    if not symbols and (intent.get("needs_stock") or any(k in message.lower() for k in ["it", "that stock", "the stock", "earlier", "previous"])):
        if mem.last_symbol:
            symbols = [mem.last_symbol]
    topics = _topics_from_text(message)
    cache_key = hashlib.sha1(f"{conversation_id}|{mode}|{','.join(symbols)}|{message.lower()}".encode()).hexdigest()
    cached = _cache_get(cache_key)
    if cached:
        return {**cached, "cached": True}

    _save_message(db, conversation_id, "user", message, mode, symbols, topics)
    ctx = await _build_context(message, mode, symbols, topics, db)
    memory_docs = _rag_query(message, db, conversation_id)
    memory_doc_objs = [
        _doc("chat_memory", "Conversation memory", doc, {"conversation_id": conversation_id, "source": "chat_memory"})
        for doc in memory_docs
    ]
    collections = _collections_for_intent(intent, mode, symbols, topics)
    live_docs = ctx.get("rag_live_docs", []) + memory_doc_objs
    if payload.get("index_rag"):
        _index_rag_docs(live_docs)
    retrieved_docs = _hybrid_retrieve(message, live_docs, collections, limit=12)
    reasoning = _reasoning_context(ctx, retrieved_docs)
    prompt = _build_prompt(
        message,
        mode,
        symbols,
        ctx,
        memory_docs,
        _recent_history(db, conversation_id),
        retrieved_docs,
        reasoning,
        intent,
    )
    llm_reply = _ollama_generate(prompt)
    reply = llm_reply or _fallback_reply(mode, symbols, topics, ctx)
    validation = _validate_response(reply, symbols, ctx, retrieved_docs, db)
    if llm_reply and not validation["ok"]:
        repair_prompt = (
            prompt
            + "\n\nResponse validation failed with issues: "
            + json.dumps(validation["issues"])
            + "\nRegenerate using only the ARGUS RAG context. Do not include unverified symbols or prices."
        )
        repaired = _ollama_generate(repair_prompt)
        repaired_validation = _validate_response(repaired or "", symbols, ctx, retrieved_docs, db)
        if repaired and repaired_validation["ok"]:
            reply = repaired
            validation = repaired_validation
        else:
            reply = _fallback_reply(mode, symbols, topics, ctx)
            validation = _validate_response(reply, symbols, ctx, retrieved_docs, db)
    reply = _append_grounding(reply, retrieved_docs, reasoning, validation)

    if symbols:
        mem.last_symbol = symbols[0]
        mem.last_topic = "stock_analysis" if ctx.get("stocks") else mode
        db.add(StockDiscussionModel(conversation_id=conversation_id, symbol=symbols[0], question=message, answer=reply, sentiment="NEUTRAL"))
    elif topics:
        mem.last_topic = topics[0]

    mem.summary = f"Last mode: {mode}. Last symbols: {','.join(symbols) if symbols else mem.last_symbol or 'none'}."
    mem.updated_at = datetime.utcnow()
    db.commit()
    _save_message(db, conversation_id, "assistant", reply, mode, symbols, topics)
    _rag_add(
        f"Q: {message}\nA: {reply}",
        {"conversation_id": conversation_id, "mode": mode, "symbols": ",".join(symbols), "topics": ",".join(topics)},
        "chat_memory",
    )

    result = {
        "reply": reply,
        "mode": mode,
        "symbols": symbols,
        "source": "ollama_argus_rag" if llm_reply else "argus_context",
        "rag": _rag_status(),
        "intent": intent,
        "confidence": _grounding_summary(retrieved_docs, reasoning)[0],
        "sources_used": _grounding_summary(retrieved_docs, reasoning)[1],
        "validation": validation,
        "retrieved_context": [
            {
                "collection": d.get("collection"),
                "title": d.get("title") or d.get("metadata", {}).get("title"),
                "method": d.get("method"),
                "score": d.get("score"),
                "metadata": d.get("metadata", {}),
            }
            for d in retrieved_docs
        ],
    }
    _cache_set(cache_key, result)
    return result


@router.post("/analyze-stock")
async def analyze_stock(payload: dict, db: Session = Depends(get_db)):
    symbol = str(payload.get("symbol", "")).upper().strip()
    if not symbol:
        return {"reply": "Data unavailable. Symbol is required."}
    symbol = (_symbols_from_text(symbol, db) or [symbol])[0]
    ctx = await _stock_context(symbol)
    reply = _format_stock_analysis(ctx)
    conversation_id = str(payload.get("conversation_id") or "default")
    db.add(StockDiscussionModel(conversation_id=conversation_id, symbol=symbol, question=f"Analyze {symbol}", answer=reply, sentiment="NEUTRAL"))
    db.commit()
    _rag_add(f"Analyze {symbol}\n{reply}", {"conversation_id": conversation_id, "mode": "market", "symbols": symbol}, "chat_memory")
    return {"reply": reply, "symbol": symbol}


@router.post("/portfolio-review")
async def portfolio_review(db: Session = Depends(get_db)):
    return {"reply": _format_portfolio_review(await _portfolio_context(db))}


@router.post("/explain")
async def explain(payload: dict):
    topic = str(payload.get("topic", "rsi")).lower()
    for key in LEARNING_TOPICS:
        if key in topic:
            return {"reply": _format_learning(key), "topic": key}
    return {"reply": "Data unavailable. Try RSI, MACD, ROE, PCR, or options trading.", "topic": topic}


@router.get("/history")
async def get_history(conversation_id: str = "default", limit: int = 80, db: Session = Depends(get_db)):
    rows = (
        db.query(ChatHistoryModel)
        .filter_by(conversation_id=conversation_id)
        .order_by(ChatHistoryModel.created_at.asc())
        .limit(limit)
        .all()
    )
    return [{
        "id": r.id,
        "role": r.role,
        "content": r.message,
        "mode": r.mode,
        "symbols": [s for s in (r.symbols or "").split(",") if s],
        "topics": [t for t in (r.topics or "").split(",") if t],
        "timestamp": r.created_at.isoformat(),
    } for r in rows]


@router.delete("/history")
async def clear_history(conversation_id: str = "default", db: Session = Depends(get_db)):
    db.query(ChatHistoryModel).filter_by(conversation_id=conversation_id).delete()
    db.query(ConversationMemoryModel).filter_by(conversation_id=conversation_id).delete()
    db.query(StockDiscussionModel).filter_by(conversation_id=conversation_id).delete()
    db.commit()
    return {"status": "success", "message": "Chat history cleared"}


@router.post("/rag/reindex")
async def reindex_rag(payload: dict | None = None, db: Session = Depends(get_db)):
    payload = payload or {}
    symbols = [str(s).upper().strip() for s in payload.get("symbols", []) if str(s).strip()]
    if not symbols:
        symbols = _watchlist_context(db)[:10]

    docs: list[dict] = []
    for symbol in symbols[:20]:
        docs.extend(_stock_docs(await _stock_context(symbol)))

    portfolio = await _portfolio_context(db)
    docs.extend(_portfolio_docs(portfolio))
    docs.extend(_learning_docs(list(LEARNING_TOPICS)))
    _index_rag_docs(docs)

    by_collection: dict[str, int] = {}
    for doc in docs:
        key = doc.get("collection", "unknown")
        by_collection[key] = by_collection.get(key, 0) + 1

    return {
        "status": "success",
        "indexed_documents": len(docs),
        "collections": by_collection,
        "rag": _rag_status(),
    }


@router.get("/status")
async def chat_status(db: Session = Depends(get_db)):
    ollama = _ollama_status()
    count = db.query(ChatHistoryModel).count()
    return {
        "status": "online",
        "ollama": {**ollama, "chat_model": CHAT_MODEL, "embed_model": EMBED_MODEL},
        "rag": _rag_status(),
        "finbert": {"available": False, "fallback": "News service FinBERT-lite unless transformers model is installed"},
        "memory": {
            "history_messages": count,
            "stock_discussions": db.query(StockDiscussionModel).count(),
            "watchlist_symbols": _watchlist_context(db),
        },
        "routes": [
            "/api/chat/query",
            "/api/chat/analyze-stock",
            "/api/chat/portfolio-review",
            "/api/chat/explain",
            "/api/chat/history",
            "/api/chat/rag/reindex",
            "/api/chat/status",
        ],
    }
