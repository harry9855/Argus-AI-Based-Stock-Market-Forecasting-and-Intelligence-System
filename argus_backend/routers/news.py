"""
/api/news  — Step 5
Real news articles via NewsAPI + VADER/TextBlob sentiment scoring.

Endpoints:
  GET /api/news/{symbol}            Latest 20 articles for a stock
  GET /api/news/sentiment/{symbol}  Overall NLP sentiment score (0–100)
  GET /api/news/market              General Indian market news
"""

from fastapi import APIRouter, HTTPException
from datetime import datetime, timedelta
import httpx
import logging

from core.config import settings
from core.cache import cache_get, cache_set

logger = logging.getLogger("argus.news")
router = APIRouter()

# ── Sentiment library (VADER preferred, TextBlob fallback) ────────────────────
try:
    from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer
    _analyzer = SentimentIntensityAnalyzer()
    def _score_text(text: str) -> float:
        """Returns compound score −1 to +1"""
        return _analyzer.polarity_scores(text)["compound"]
    SENTIMENT_ENGINE = "VADER"
except ImportError:
    try:
        from textblob import TextBlob
        def _score_text(text: str) -> float:
            return TextBlob(text).sentiment.polarity   # −1 to +1
        SENTIMENT_ENGINE = "TextBlob"
    except ImportError:
        def _score_text(text: str) -> float:
            return 0.0
        SENTIMENT_ENGINE = "none"

logger.info(f"[News] Sentiment engine: {SENTIMENT_ENGINE}")


# ── Company name lookup for better news queries ───────────────────────────────
COMPANY_NAMES = {
    "RELIANCE":   "Reliance Industries",
    "TCS":        "Tata Consultancy Services",
    "INFY":       "Infosys",
    "HDFCBANK":   "HDFC Bank",
    "ICICIBANK":  "ICICI Bank",
    "SBIN":       "State Bank of India",
    "WIPRO":      "Wipro",
    "BHARTIARTL": "Bharti Airtel",
    "BAJFINANCE": "Bajaj Finance",
    "MARUTI":     "Maruti Suzuki",
    "TATAMOTORS": "Tata Motors",
    "HINDUNILVR": "Hindustan Unilever",
    "AXISBANK":   "Axis Bank",
    "KOTAKBANK":  "Kotak Mahindra Bank",
    "LT":         "Larsen Toubro",
    "HCLTECH":    "HCL Technologies",
    "ITC":        "ITC Limited",
    "SUNPHARMA":  "Sun Pharmaceutical",
    "ULTRACEMCO": "UltraTech Cement",
    "ASIANPAINT": "Asian Paints",
    "ADANIENT":   "Adani Enterprises",
    "ADANIPORTS": "Adani Ports",
    "ONGC":       "ONGC",
    "NTPC":       "NTPC",
    "POWERGRID":  "Power Grid Corporation",
}


def _company_query(symbol: str) -> str:
    """Build a NewsAPI search query for the stock."""
    sym = symbol.upper().replace(".NS", "").replace(".BO", "")
    name = COMPANY_NAMES.get(sym, sym)
    return f'"{name}" OR "{sym}" stock India'


def _score_to_label(score: float) -> str:
    if score >= 0.05:   return "positive"
    if score <= -0.05:  return "negative"
    return "neutral"


def _sentiment_to_100(compound: float) -> float:
    """Map −1..+1 compound score to 0–100 scale."""
    return round((compound + 1) / 2 * 100, 1)


async def _fetch_news(query: str, page_size: int = 20) -> list:
    """Call NewsAPI and return raw articles."""
    key = settings.NEWS_API_KEY
    if not key or key == "your_key_here":
        return []

    from_date = (datetime.utcnow() - timedelta(days=7)).strftime("%Y-%m-%d")
    params = {
        "q":          query,
        "language":   "en",
        "sortBy":     "publishedAt",
        "pageSize":   page_size,
        "from":       from_date,
        "apiKey":     key,
    }
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(settings.NEWS_API_URL, params=params)
            if resp.status_code != 200:
                logger.warning(f"[News] NewsAPI {resp.status_code}: {resp.text[:200]}")
                return []
            data = resp.json()
            return data.get("articles", [])
    except Exception as e:
        logger.error(f"[News] Fetch error: {e}")
        return []


def _process_articles(articles: list) -> list:
    """Score each article and return cleaned list."""
    processed = []
    for a in articles:
        title       = a.get("title") or ""
        description = a.get("description") or ""
        text        = f"{title}. {description}"

        compound = _score_text(text)
        sentiment = _score_to_label(compound)

        processed.append({
            "title":       title,
            "description": description[:200] if description else "",
            "source":      a.get("source", {}).get("name", "Unknown"),
            "url":         a.get("url", ""),
            "published_at": a.get("publishedAt", ""),
            "sentiment":   sentiment,
            "score":       round(compound, 4),
            "score_100":   _sentiment_to_100(compound),
        })
    return processed


# ─────────────────────────────────────────────────────────────────────────────
# Endpoints
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/{symbol}")
async def get_stock_news(symbol: str):
    """
    Latest 20 news articles for a stock with sentiment scores.
    Cached for 30 minutes.
    """
    sym = symbol.upper().replace(".NS", "").replace(".BO", "")
    ck  = f"news:{sym}"
    cached = cache_get(ck)
    if cached:
        return cached

    if not settings.NEWS_API_KEY or settings.NEWS_API_KEY == "your_key_here":
        # Return graceful mock when API key not set
        return {
            "symbol":    sym,
            "articles":  _mock_articles(sym),
            "overall_sentiment": 55.0,
            "overall_label":     "neutral",
            "article_count":     6,
            "sentiment_engine":  SENTIMENT_ENGINE,
            "mock": True,
            "message": "Add NEWS_API_KEY to .env for real news",
        }

    query    = _company_query(sym)
    articles = await _fetch_news(query, page_size=20)
    processed = _process_articles(articles)

    # Overall sentiment = average of individual scores
    if processed:
        avg_compound = sum(a["score"] for a in processed) / len(processed)
        overall_100  = _sentiment_to_100(avg_compound)
        overall_label = _score_to_label(avg_compound)
    else:
        overall_100  = 50.0
        overall_label = "neutral"

    result = {
        "symbol":            sym,
        "articles":          processed,
        "overall_sentiment": overall_100,
        "overall_label":     overall_label,
        "article_count":     len(processed),
        "sentiment_engine":  SENTIMENT_ENGINE,
        "mock":              False,
        "fetched_at":        datetime.utcnow().isoformat(),
    }
    cache_set(ck, result, ttl=1800)  # 30 min
    return result


@router.get("/sentiment/{symbol}")
async def get_news_sentiment(symbol: str):
    """
    Returns only the sentiment score for a symbol (quick endpoint).
    Used by Market Sentiment page to enrich the Fear & Greed index.
    """
    sym = symbol.upper().replace(".NS", "").replace(".BO", "")
    ck  = f"news_sentiment:{sym}"
    cached = cache_get(ck)
    if cached:
        return cached

    # Re-use full news endpoint data if already cached
    full = cache_get(f"news:{sym}")
    if full:
        result = {
            "symbol":   sym,
            "score":    full["overall_sentiment"],
            "label":    full["overall_label"],
            "articles": full["article_count"],
        }
        cache_set(ck, result, ttl=1800)
        return result

    # Otherwise fetch fresh
    if not settings.NEWS_API_KEY or settings.NEWS_API_KEY == "your_key_here":
        return {"symbol": sym, "score": 50.0, "label": "neutral", "articles": 0, "mock": True}

    query    = _company_query(sym)
    articles = await _fetch_news(query, page_size=10)
    processed = _process_articles(articles)

    if processed:
        avg  = sum(a["score"] for a in processed) / len(processed)
        score = _sentiment_to_100(avg)
        label = _score_to_label(avg)
    else:
        score, label = 50.0, "neutral"

    result = {"symbol": sym, "score": score, "label": label, "articles": len(processed)}
    cache_set(ck, result, ttl=1800)
    return result


@router.get("/market/india")
async def get_market_news():
    """
    General Indian market news — used by Market Sentiment page news feed.
    Cached for 30 minutes.
    """
    ck = "news:market:india"
    cached = cache_get(ck)
    if cached:
        return cached

    if not settings.NEWS_API_KEY or settings.NEWS_API_KEY == "your_key_here":
        return {
            "articles": _mock_market_news(),
            "overall_sentiment": 55.0,
            "overall_label":     "neutral",
            "mock": True,
        }

    query    = "Indian stock market NIFTY SENSEX BSE NSE"
    articles = await _fetch_news(query, page_size=15)
    processed = _process_articles(articles)

    if processed:
        avg = sum(a["score"] for a in processed) / len(processed)
        overall = _sentiment_to_100(avg)
        label   = _score_to_label(avg)
    else:
        overall, label = 50.0, "neutral"

    result = {
        "articles":          processed,
        "overall_sentiment": overall,
        "overall_label":     label,
        "mock":              False,
        "fetched_at":        datetime.utcnow().isoformat(),
    }
    cache_set(ck, result, ttl=1800)
    return result


# ─────────────────────────────────────────────────────────────────────────────
# Mock data (shown when NEWS_API_KEY not configured)
# ─────────────────────────────────────────────────────────────────────────────

def _mock_articles(symbol: str) -> list:
    name = COMPANY_NAMES.get(symbol, symbol)
    return [
        {"title": f"{name} Q4 results beat estimates; profit up 18% YoY",
         "source": "Economic Times", "published_at": "", "sentiment": "positive",
         "score": 0.62, "score_100": 81.0, "url": "", "description": ""},
        {"title": f"{name} signs major deal worth ₹2,400 Cr",
         "source": "Mint", "published_at": "", "sentiment": "positive",
         "score": 0.48, "score_100": 74.0, "url": "", "description": ""},
        {"title": f"Analysts maintain Buy on {name}; target raised",
         "source": "Moneycontrol", "published_at": "", "sentiment": "positive",
         "score": 0.35, "score_100": 67.5, "url": "", "description": ""},
        {"title": f"{name} faces margin pressure in current quarter",
         "source": "Business Standard", "published_at": "", "sentiment": "negative",
         "score": -0.28, "score_100": 36.0, "url": "", "description": ""},
        {"title": f"FII selling weighs on {name} despite strong fundamentals",
         "source": "CNBC-TV18", "published_at": "", "sentiment": "negative",
         "score": -0.18, "score_100": 41.0, "url": "", "description": ""},
        {"title": f"{name} management signals stable outlook for FY25",
         "source": "BloombergQuint", "published_at": "", "sentiment": "neutral",
         "score": 0.04, "score_100": 52.0, "url": "", "description": ""},
    ]


def _mock_market_news() -> list:
    return [
        {"title": "RBI holds rates steady; maintains accommodative stance",
         "source": "Economic Times", "published_at": "", "sentiment": "positive",
         "score": 0.55, "score_100": 77.5, "url": "", "description": ""},
        {"title": "FII inflows surge ₹12,400 Cr; market sentiment improves",
         "source": "Mint", "published_at": "", "sentiment": "positive",
         "score": 0.62, "score_100": 81.0, "url": "", "description": ""},
        {"title": "Crude oil rises to $82 — inflation concerns resurface",
         "source": "Business Standard", "published_at": "", "sentiment": "negative",
         "score": -0.35, "score_100": 32.5, "url": "", "description": ""},
        {"title": "IT sector Q4 preview: Cautious optimism ahead of results",
         "source": "Moneycontrol", "published_at": "", "sentiment": "neutral",
         "score": 0.08, "score_100": 54.0, "url": "", "description": ""},
        {"title": "NIFTY realty index surges 4% on policy boost",
         "source": "CNBC-TV18", "published_at": "", "sentiment": "positive",
         "score": 0.72, "score_100": 86.0, "url": "", "description": ""},
        {"title": "Auto sector headwinds from rising raw material costs",
         "source": "BloombergQuint", "published_at": "", "sentiment": "negative",
         "score": -0.42, "score_100": 29.0, "url": "", "description": ""},
        {"title": "Domestic mutual fund SIP inflows hit all-time high",
         "source": "Economic Times", "published_at": "", "sentiment": "positive",
         "score": 0.58, "score_100": 79.0, "url": "", "description": ""},
    ]
