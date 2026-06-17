"""
/api/market — market data endpoints with expanded NSE symbol list
"""

from fastapi import APIRouter, HTTPException, Query
from typing import List
import yfinance as yf
import pandas as pd
from datetime import datetime

from core.config import settings
from core.cache import cache_clear_prefix, cache_get, cache_set
from models.schemas import QuoteSchema, OHLCVSchema

router = APIRouter()


@router.post("/cache/clear")
async def clear_market_cache():
    for prefix in ("quote:", "ohlcv:", "df:", "signals:", "predict:", "smart_predict:", "intraday_predict:", "market_sentiment"):
        cache_clear_prefix(prefix)
    return {"status": "success", "message": "Market and prediction cache cleared"}

# ── All valid timeframe mappings ───────────────────────────────────────────────
TF_MAP = {
    "1D":  ("5m",  "1d"),
    "1W":  ("1h",  "5d"),
    "1M":  ("1d",  "1mo"),
    "3M":  ("1d",  "3mo"),
    "6M":  ("1wk", "6mo"),
    "1Y":  ("1wk", "1y"),
    "60":  ("1d",  "3mo"),
    "90":  ("1d",  "3mo"),
    "180": ("1wk", "6mo"),
    "365": ("1wk", "1y"),
}
VALID_INTERVALS = {"1m","2m","5m","15m","30m","60m","90m","1h","1d","5d","1wk","1mo","3mo"}
VALID_PERIODS   = {"1d","5d","1mo","3mo","6mo","1y","2y","5y","10y","ytd","max"}

# ── Expanded NSE symbol list ───────────────────────────────────────────────────
NSE_SYMBOLS = [
    # Large Cap
    {"symbol": "RELIANCE",    "name": "Reliance Industries",          "sector": "Energy"},
    {"symbol": "TCS",         "name": "Tata Consultancy Services",    "sector": "IT"},
    {"symbol": "INFY",        "name": "Infosys",                      "sector": "IT"},
    {"symbol": "HDFCBANK",    "name": "HDFC Bank",                    "sector": "Banking"},
    {"symbol": "ICICIBANK",   "name": "ICICI Bank",                   "sector": "Banking"},
    {"symbol": "WIPRO",       "name": "Wipro",                        "sector": "IT"},
    {"symbol": "LT",          "name": "Larsen & Toubro",              "sector": "Infrastructure"},
    {"symbol": "AXISBANK",    "name": "Axis Bank",                    "sector": "Banking"},
    {"symbol": "MARUTI",      "name": "Maruti Suzuki",                "sector": "Auto"},
    {"symbol": "SUNPHARMA",   "name": "Sun Pharmaceutical",           "sector": "Pharma"},
    {"symbol": "BAJFINANCE",  "name": "Bajaj Finance",                "sector": "NBFC"},
    {"symbol": "TITAN",       "name": "Titan Company",                "sector": "Consumer"},
    {"symbol": "NESTLEIND",   "name": "Nestle India",                 "sector": "FMCG"},
    {"symbol": "HINDUNILVR",  "name": "Hindustan Unilever",           "sector": "FMCG"},
    {"symbol": "KOTAKBANK",   "name": "Kotak Mahindra Bank",          "sector": "Banking"},
    {"symbol": "ASIANPAINT",  "name": "Asian Paints",                 "sector": "Consumer"},
    {"symbol": "TATASTEEL",   "name": "Tata Steel",                   "sector": "Metals"},
    {"symbol": "POWERGRID",   "name": "Power Grid Corporation",       "sector": "Utilities"},
    {"symbol": "ONGC",        "name": "Oil and Natural Gas Corp",     "sector": "Energy"},
    {"symbol": "SBIN",        "name": "State Bank of India",          "sector": "Banking"},
    {"symbol": "BHARTIARTL",  "name": "Bharti Airtel",                "sector": "Telecom"},
    {"symbol": "ADANIENT",    "name": "Adani Enterprises",            "sector": "Conglomerate"},
    {"symbol": "ADANIPORTS",  "name": "Adani Ports",                  "sector": "Infrastructure"},
    {"symbol": "ULTRACEMCO",  "name": "UltraTech Cement",             "sector": "Cement"},
    {"symbol": "TECHM",       "name": "Tech Mahindra",                "sector": "IT"},
    {"symbol": "HCLTECH",     "name": "HCL Technologies",             "sector": "IT"},
    {"symbol": "DRREDDY",     "name": "Dr. Reddy's Laboratories",     "sector": "Pharma"},
    {"symbol": "CIPLA",       "name": "Cipla",                        "sector": "Pharma"},
    {"symbol": "DIVISLAB",    "name": "Divi's Laboratories",          "sector": "Pharma"},
    {"symbol": "BAJAJFINSV",  "name": "Bajaj Finserv",                "sector": "NBFC"},
    {"symbol": "EICHERMOT",   "name": "Eicher Motors",                "sector": "Auto"},
    {"symbol": "TATAMOTORS",  "name": "Tata Motors",                  "sector": "Auto"},
    {"symbol": "MM",          "name": "Mahindra & Mahindra",          "sector": "Auto"},
    {"symbol": "INDUSINDBK",  "name": "IndusInd Bank",                "sector": "Banking"},
    {"symbol": "JSWSTEEL",    "name": "JSW Steel",                    "sector": "Metals"},
    {"symbol": "COALINDIA",   "name": "Coal India",                   "sector": "Mining"},
    {"symbol": "NTPC",        "name": "NTPC",                         "sector": "Utilities"},
    {"symbol": "BPCL",        "name": "BPCL",                         "sector": "Energy"},
    {"symbol": "GRASIM",      "name": "Grasim Industries",            "sector": "Cement"},
    {"symbol": "HEROMOTOCO",  "name": "Hero MotoCorp",                "sector": "Auto"},
    # Mid Cap
    {"symbol": "WAAREEENER",  "name": "Waaree Energies",              "sector": "Renewable Energy"},
    {"symbol": "TATAPOWER",   "name": "Tata Power",                   "sector": "Utilities"},
    {"symbol": "ADANIGREEN",  "name": "Adani Green Energy",           "sector": "Renewable Energy"},
    {"symbol": "RECLTD",      "name": "REC Limited",                  "sector": "Finance"},
    {"symbol": "PFC",         "name": "Power Finance Corporation",    "sector": "Finance"},
    {"symbol": "IREDA",       "name": "Indian Renewable Energy Dev",  "sector": "Renewable Energy"},
    {"symbol": "SUZLON",      "name": "Suzlon Energy",                "sector": "Renewable Energy"},
    {"symbol": "ZOMATO",      "name": "Zomato",                       "sector": "Consumer Tech"},
    {"symbol": "PAYTM",       "name": "Paytm (One97 Communications)", "sector": "Fintech"},
    {"symbol": "NYKAA",       "name": "Nykaa (FSN E-Commerce)",       "sector": "Consumer Tech"},
    {"symbol": "DELHIVERY",   "name": "Delhivery",                    "sector": "Logistics"},
    {"symbol": "POLICYBZR",   "name": "PB Fintech (PolicyBazaar)",    "sector": "Fintech"},
    {"symbol": "IRCTC",       "name": "Indian Railway Catering",      "sector": "Tourism"},
    {"symbol": "HAL",         "name": "Hindustan Aeronautics",        "sector": "Defence"},
    {"symbol": "BEL",         "name": "Bharat Electronics",           "sector": "Defence"},
    {"symbol": "MAZAGON",     "name": "Mazagon Dock Shipbuilders",    "sector": "Defence"},
    {"symbol": "DMART",       "name": "Avenue Supermarts (DMart)",    "sector": "Retail"},
    {"symbol": "TRENT",       "name": "Trent",                        "sector": "Retail"},
    {"symbol": "JUBLFOOD",    "name": "Jubilant FoodWorks",           "sector": "Food"},
    {"symbol": "MCDOWELL-N",  "name": "United Spirits",               "sector": "Consumer"},
    {"symbol": "UBL",         "name": "United Breweries",             "sector": "Consumer"},
    {"symbol": "GODREJCP",    "name": "Godrej Consumer Products",     "sector": "FMCG"},
    {"symbol": "MARICO",      "name": "Marico",                       "sector": "FMCG"},
    {"symbol": "DABUR",       "name": "Dabur India",                  "sector": "FMCG"},
    {"symbol": "COLPAL",      "name": "Colgate-Palmolive India",      "sector": "FMCG"},
    {"symbol": "PIDILITIND",  "name": "Pidilite Industries",          "sector": "Chemicals"},
    {"symbol": "BERGEPAINT",  "name": "Berger Paints",                "sector": "Consumer"},
    {"symbol": "KANSAINER",   "name": "Kansai Nerolac Paints",        "sector": "Consumer"},
    {"symbol": "AUROPHARMA",  "name": "Aurobindo Pharma",             "sector": "Pharma"},
    {"symbol": "BIOCON",      "name": "Biocon",                       "sector": "Pharma"},
    {"symbol": "LUPIN",       "name": "Lupin",                        "sector": "Pharma"},
    {"symbol": "TORNTPHARM",  "name": "Torrent Pharmaceuticals",      "sector": "Pharma"},
    {"symbol": "MUTHOOTFIN",  "name": "Muthoot Finance",              "sector": "NBFC"},
    {"symbol": "CHOLAFIN",    "name": "Cholamandalam Investment",     "sector": "NBFC"},
    {"symbol": "SBICARD",     "name": "SBI Cards",                    "sector": "NBFC"},
    {"symbol": "BANDHANBNK",  "name": "Bandhan Bank",                 "sector": "Banking"},
    {"symbol": "FEDERALBNK",  "name": "Federal Bank",                 "sector": "Banking"},
    {"symbol": "IDFCFIRSTB",  "name": "IDFC First Bank",              "sector": "Banking"},
    {"symbol": "RBLBANK",     "name": "RBL Bank",                     "sector": "Banking"},
    {"symbol": "CANBK",       "name": "Canara Bank",                  "sector": "Banking"},
    {"symbol": "BANKBARODA",  "name": "Bank of Baroda",               "sector": "Banking"},
    {"symbol": "PNB",         "name": "Punjab National Bank",         "sector": "Banking"},
    {"symbol": "UNIONBANK",   "name": "Union Bank of India",          "sector": "Banking"},
    {"symbol": "SAIL",        "name": "Steel Authority of India",     "sector": "Metals"},
    {"symbol": "HINDALCO",    "name": "Hindalco Industries",          "sector": "Metals"},
    {"symbol": "VEDL",        "name": "Vedanta",                      "sector": "Metals"},
    {"symbol": "NATIONALUM",  "name": "National Aluminium",           "sector": "Metals"},
    {"symbol": "NMDC",        "name": "NMDC",                         "sector": "Mining"},
    {"symbol": "GMRAIRPORT",  "name": "GMR Airports Infrastructure",  "sector": "Infrastructure"},
    {"symbol": "MINDTREE",    "name": "LTIMindtree",                  "sector": "IT"},
    {"symbol": "MPHASIS",     "name": "Mphasis",                      "sector": "IT"},
    {"symbol": "COFORGE",     "name": "Coforge",                      "sector": "IT"},
    {"symbol": "PERSISTENT",  "name": "Persistent Systems",           "sector": "IT"},
    {"symbol": "LTTS",        "name": "L&T Technology Services",      "sector": "IT"},
    {"symbol": "KPITTECH",    "name": "KPIT Technologies",            "sector": "IT"},
    {"symbol": "TATACOMM",    "name": "Tata Communications",          "sector": "Telecom"},
    {"symbol": "IDEA",        "name": "Vodafone Idea",                "sector": "Telecom"},
    {"symbol": "INDUSTOWER",  "name": "Indus Towers",                 "sector": "Telecom"},
    {"symbol": "APOLLOHOSP",  "name": "Apollo Hospitals",             "sector": "Healthcare"},
    {"symbol": "FORTIS",      "name": "Fortis Healthcare",            "sector": "Healthcare"},
    {"symbol": "MAXHEALTH",   "name": "Max Healthcare",               "sector": "Healthcare"},
    {"symbol": "LALPATHLAB",  "name": "Dr Lal PathLabs",              "sector": "Healthcare"},
    {"symbol": "METROPOLIS",  "name": "Metropolis Healthcare",        "sector": "Healthcare"},
    {"symbol": "OBEROIRLTY",  "name": "Oberoi Realty",                "sector": "Realty"},
    {"symbol": "DLF",         "name": "DLF",                          "sector": "Realty"},
    {"symbol": "GODREJPROP",  "name": "Godrej Properties",            "sector": "Realty"},
    {"symbol": "PRESTIGE",    "name": "Prestige Estates",             "sector": "Realty"},
    {"symbol": "PHOENIXLTD",  "name": "Phoenix Mills",                "sector": "Realty"},
]


def nse_symbol(symbol: str) -> str:
    symbol = symbol.upper().strip()
    if symbol.startswith("^"):
        return symbol
    if symbol.endswith(".NS") or symbol.endswith(".BO"):
        return symbol
    return f"{symbol}{settings.NSE_SUFFIX}"


def parse_quote(info: dict, symbol: str) -> QuoteSchema:
    price      = info.get("currentPrice") or info.get("regularMarketPrice") or 0
    prev_close = info.get("previousClose") or price
    change     = round(float(price) - float(prev_close), 2)
    change_pct = round((change / float(prev_close) * 100) if prev_close else 0, 2)
    return QuoteSchema(
        symbol        = symbol,
        name          = info.get("longName") or info.get("shortName") or symbol,
        price         = round(float(price), 2),
        change        = change,
        change_percent= change_pct,
        volume        = info.get("regularMarketVolume") or 0,
        open          = round(float(info.get("open") or price), 2),
        high          = round(float(info.get("dayHigh") or price), 2),
        low           = round(float(info.get("dayLow") or price), 2),
        prev_close    = round(float(prev_close), 2),
        market_cap    = info.get("marketCap"),
        pe            = info.get("trailingPE"),
        high_52w      = info.get("fiftyTwoWeekHigh"),
        low_52w       = info.get("fiftyTwoWeekLow"),
        sector        = info.get("sector"),
        is_index      = symbol.startswith("^"),
    )


@router.get("/quote/{symbol}", response_model=QuoteSchema)
async def get_quote(symbol: str):
    yfm = nse_symbol(symbol)
    key = f"quote:{yfm}"
    cached = cache_get(key)
    if cached:
        return cached
    try:
        info = yf.Ticker(yfm).info
        if not info or (info.get("regularMarketPrice") is None and info.get("currentPrice") is None):
            raise HTTPException(status_code=404, detail=f"Symbol '{symbol}' not found on NSE")
        quote = parse_quote(info, symbol.upper())
        cache_set(key, quote, ttl=settings.CACHE_TTL_QUOTE)
        return quote
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/quotes", response_model=List[QuoteSchema])
async def get_quotes(symbols: str = Query(...)):
    syms = [s.strip() for s in symbols.split(",") if s.strip()][:20]
    results = []
    for sym in syms:
        try:
            results.append(await get_quote(sym))
        except Exception:
            pass
    return results


@router.get("/ohlcv/{symbol}", response_model=List[OHLCVSchema])
async def get_ohlcv(
    symbol:    str,
    timeframe: str = Query("3M"),
    period:    str = Query("3mo"),
    interval:  str = Query(""),
):
    tf_key = timeframe if timeframe in TF_MAP else timeframe.upper()
    if tf_key in TF_MAP:
        yf_interval, yf_period = TF_MAP[tf_key]
    elif interval in VALID_INTERVALS:
        yf_interval = interval
        yf_period   = period if period in VALID_PERIODS else "3mo"
    elif timeframe in VALID_INTERVALS:
        yf_interval = timeframe
        yf_period   = period if period in VALID_PERIODS else "3mo"
    else:
        yf_interval, yf_period = "1d", "3mo"

    yfm = nse_symbol(symbol)
    key = f"ohlcv:{yfm}:{yf_interval}:{yf_period}"
    cached = cache_get(key)
    if cached:
        return cached

    try:
        df = yf.Ticker(yfm).history(interval=yf_interval, period=yf_period)
        if df.empty:
            raise HTTPException(status_code=404, detail=f"No data for '{symbol}'")

        df.index = pd.to_datetime(df.index)
        candles = []
        for ts, row in df.iterrows():
            ts_naive = ts.replace(tzinfo=None) if hasattr(ts, 'tzinfo') and ts.tzinfo else ts
            candles.append(OHLCVSchema(
                timestamp = int(ts_naive.timestamp() * 1000),
                date      = ts_naive.strftime("%d %b"),
                open      = round(float(row["Open"]),  2),
                high      = round(float(row["High"]),  2),
                low       = round(float(row["Low"]),   2),
                close     = round(float(row["Close"]), 2),
                volume    = int(row.get("Volume", 0)),
            ))
        cache_set(key, candles, ttl=settings.CACHE_TTL_OHLCV)
        return candles
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"OHLCV error: {str(e)}")


@router.get("/indices", response_model=List[QuoteSchema])
async def get_indices():
    results = []
    for sym in settings.PERMANENT_INDICES:
        try:
            results.append(await get_quote(sym))
        except Exception:
            pass
    return results


@router.get("/search")
async def search_stocks(q: str = Query(..., min_length=1)):
    q_clean = q.strip()
    q_lower = q_clean.lower()
    matches = [
        s for s in NSE_SYMBOLS
        if q_lower in s["symbol"].lower() or q_lower in s["name"].lower()
    ]
    seen = {s["symbol"] for s in matches}
    try:
        for item in yf.Search(q_clean, max_results=20).quotes:
            exchange = str(item.get("exchange", "")).upper()
            quote_type = str(item.get("quoteType", "")).upper()
            raw_symbol = str(item.get("symbol", "")).upper()
            if quote_type not in ("EQUITY", "ETF") or exchange not in ("NSI", "NSE", "BSE", "BOM"):
                continue
            symbol = raw_symbol[:-3] if raw_symbol.endswith(".NS") else raw_symbol
            if symbol in seen:
                continue
            matches.append({
                "symbol": symbol,
                "name": item.get("longname") or item.get("shortname") or symbol,
                "sector": "BSE" if symbol.endswith(".BO") else "NSE",
                "exchange": "BSE" if symbol.endswith(".BO") else "NSE",
            })
            seen.add(symbol)
    except Exception:
        pass
    return matches[:20]
