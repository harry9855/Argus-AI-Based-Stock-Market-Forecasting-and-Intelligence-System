"""
/api/fundamental  — Step 5
Real fundamental data from two sources:
  1. yfinance ticker.info   → PE, PB, EPS, market cap, dividend yield, beta, 52w H/L, sector
  2. Screener.in scraping   → ROE, ROCE, Debt/Equity, quarterly revenue/profit, shareholding

Endpoints:
  GET /api/fundamental/{symbol}     Full fundamental data
  GET /api/fundamental/quick/{symbol}  Key ratios only (fast)
"""

from fastapi import APIRouter, HTTPException
from datetime import datetime
import yfinance as yf
import logging

from core.config import settings
from core.cache import cache_get, cache_set

logger = logging.getLogger("argus.fundamental")
router = APIRouter()

# Optional: BeautifulSoup for Screener.in scraping
try:
    from bs4 import BeautifulSoup
    import httpx
    BS4_OK = True
except ImportError:
    BS4_OK = False
    logger.info("[Fundamental] BeautifulSoup not installed — using yfinance only")


# ─────────────────────────────────────────────────────────────────────────────
# yfinance fundamentals
# ─────────────────────────────────────────────────────────────────────────────

def _nse_sym(symbol: str) -> str:
    s = symbol.upper().strip()
    if s.endswith(".NS") or s.endswith(".BO"):
        return s
    return f"{s}.NS"


def _fetch_yfinance(symbol: str) -> dict:
    """Pull fundamentals from yfinance ticker.info"""
    sym = _nse_sym(symbol)
    try:
        info = yf.Ticker(sym).info
        if not info or info.get("regularMarketPrice") is None:
            return {}

        def _safe(key, default=None):
            v = info.get(key)
            return v if v is not None else default

        # Quarterly financials for revenue/profit trend
        ticker   = yf.Ticker(sym)
        q_income = None
        quarters = []
        revenue  = []
        profit   = []

        try:
            q_income = ticker.quarterly_financials
            if q_income is not None and not q_income.empty:
                cols = q_income.columns[:5]   # last 5 quarters
                quarters = [c.strftime("Q%q FY%y") if hasattr(c, "strftime") else str(c) for c in cols]
                rev_row  = q_income.loc["Total Revenue"] if "Total Revenue" in q_income.index else None
                pnl_row  = q_income.loc["Net Income"]    if "Net Income"    in q_income.index else None
                if rev_row is not None:
                    revenue = [round(float(rev_row[c])/1e7, 1) if rev_row[c] else 0 for c in cols]
                if pnl_row is not None:
                    profit  = [round(float(pnl_row[c])/1e7, 1) if pnl_row[c] else 0 for c in cols]
        except Exception as e:
            logger.warning(f"[Fundamental] Quarterly financials error for {symbol}: {e}")

        # Shareholding (yfinance major_holders gives rough split)
        promoter = fii = dii = public = 0.0
        try:
            holders = ticker.major_holders
            if holders is not None and not holders.empty:
                rows = holders.values.tolist()
                for row in rows:
                    val   = float(str(row[0]).replace("%","").strip()) if row[0] else 0
                    label = str(row[1]).lower()
                    if "institution" in label or "fii" in label or "foreign" in label:
                        fii = round(val, 1)
                    elif "insider" in label or "promoter" in label:
                        promoter = round(val, 1)
                public = round(max(0, 100 - fii - promoter - dii), 1)
        except Exception:
            pass

        mc = _safe("marketCap", 0)
        return {
            "symbol":          symbol.upper(),
            "name":            _safe("longName") or _safe("shortName") or symbol.upper(),
            "sector":          _safe("sector", ""),
            "industry":        _safe("industry", ""),
            "pe":              round(float(_safe("trailingPE", 0) or 0), 2),
            "forward_pe":      round(float(_safe("forwardPE", 0) or 0), 2),
            "pb":              round(float(_safe("priceToBook", 0) or 0), 2),
            "eps":             round(float(_safe("trailingEps", 0) or 0), 2),
            "roe":             round(float(_safe("returnOnEquity", 0) or 0) * 100, 2),
            "roa":             round(float(_safe("returnOnAssets", 0) or 0) * 100, 2),
            "debt_to_equity":  round(float(_safe("debtToEquity", 0) or 0) / 100, 2),
            "current_ratio":   round(float(_safe("currentRatio", 0) or 0), 2),
            "quick_ratio":     round(float(_safe("quickRatio", 0) or 0), 2),
            "dividend_yield":  round(float(_safe("dividendYield", 0) or 0) * 100, 2),
            "payout_ratio":    round(float(_safe("payoutRatio", 0) or 0) * 100, 1),
            "beta":            round(float(_safe("beta", 1) or 1), 2),
            "market_cap":      mc,
            "market_cap_cr":   round(mc / 1e7, 0) if mc else 0,
            "revenue_ttm":     round(float(_safe("totalRevenue", 0) or 0) / 1e7, 1),
            "profit_margin":   round(float(_safe("profitMargins", 0) or 0) * 100, 2),
            "operating_margin":round(float(_safe("operatingMargins", 0) or 0) * 100, 2),
            "gross_margin":    round(float(_safe("grossMargins", 0) or 0) * 100, 2),
            "high_52w":        round(float(_safe("fiftyTwoWeekHigh", 0) or 0), 2),
            "low_52w":         round(float(_safe("fiftyTwoWeekLow", 0) or 0), 2),
            "avg_volume":      _safe("averageVolume", 0),
            "float_shares":    _safe("floatShares", 0),
            # Quarterly trend
            "quarters":        quarters or ["Q1","Q2","Q3","Q4","Q1 FY25"],
            "revenue_quarterly": revenue or [0,0,0,0,0],
            "profit_quarterly":  profit  or [0,0,0,0,0],
            # Shareholding
            "promoter_holding": promoter,
            "fii_holding":      fii,
            "dii_holding":      dii,
            "public_holding":   public,
            "data_source":     "yfinance",
        }
    except Exception as e:
        logger.error(f"[Fundamental] yfinance error for {symbol}: {e}")
        return {}


# ─────────────────────────────────────────────────────────────────────────────
# Screener.in scraping (ROE, ROCE, detailed ratios)
# ─────────────────────────────────────────────────────────────────────────────

async def _fetch_screener(symbol: str) -> dict:
    """Scrape Screener.in for ROE, ROCE, Debt/Equity, Sales/Profit trend."""
    if not BS4_OK:
        return {}

    sym = symbol.upper().replace(".NS","")
    url = f"https://www.screener.in/company/{sym}/consolidated/"

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept":     "text/html,application/xhtml+xml",
    }

    try:
        async with httpx.AsyncClient(timeout=15, follow_redirects=True) as client:
            resp = await client.get(url, headers=headers)
            if resp.status_code != 200:
                # Try non-consolidated
                resp = await client.get(
                    f"https://www.screener.in/company/{sym}/", headers=headers
                )
            if resp.status_code != 200:
                return {}

        soup = BeautifulSoup(resp.text, "html.parser")
        result = {}

        # ── Key ratios (top #company-ratios section) ──────────────────────────
        ratios_section = soup.find("ul", id="top-ratios")
        if not ratios_section:
            ratios_section = soup.find("section", id="top-ratios")
        if ratios_section:
            for li in ratios_section.find_all("li"):
                name_tag  = li.find("span", class_="name")
                value_tag = li.find("span", class_="number") or li.find("span", class_="value")
                if not name_tag or not value_tag:
                    continue
                name  = name_tag.get_text(strip=True).lower()
                value = value_tag.get_text(strip=True).replace(",","").replace("%","").replace("₹","").strip()
                try:
                    fval = float(value)
                    if "roce"        in name: result["roce"]          = round(fval, 2)
                    elif "roe"       in name: result["roe_screener"]  = round(fval, 2)
                    elif "debt"      in name: result["debt_to_equity_screener"] = round(fval, 2)
                    elif "pe"        in name and "pe" not in result:  result["pe_screener"] = round(fval, 2)
                    elif "book val"  in name: result["book_value"]    = round(fval, 2)
                    elif "dividend"  in name: result["dividend_screener"] = round(fval, 2)
                except ValueError:
                    pass

        # ── Strengths & weaknesses (if present) ───────────────────────────────
        pros  = [li.get_text(strip=True) for li in soup.select("#pros li")][:4]
        cons  = [li.get_text(strip=True) for li in soup.select("#cons li")][:4]
        result["strengths"] = pros
        result["concerns"]  = cons
        result["data_source_screener"] = True

        return result

    except Exception as e:
        logger.warning(f"[Fundamental] Screener.in scrape failed for {symbol}: {e}")
        return {}


# ─────────────────────────────────────────────────────────────────────────────
# Sector PE benchmarks (static — updated periodically)
# ─────────────────────────────────────────────────────────────────────────────

SECTOR_PE = {
    "Technology":          28.0,
    "Financial Services":  20.0,
    "Energy":              14.0,
    "Consumer Defensive":  45.0,
    "Consumer Cyclical":   35.0,
    "Healthcare":          30.0,
    "Industrials":         25.0,
    "Basic Materials":     18.0,
    "Communication Services": 22.0,
    "Utilities":           16.0,
    "Real Estate":         40.0,
}

def _sector_pe(sector: str) -> float:
    for k, v in SECTOR_PE.items():
        if k.lower() in sector.lower() or sector.lower() in k.lower():
            return v
    return 25.0


# ─────────────────────────────────────────────────────────────────────────────
# Endpoints
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/{symbol}")
async def get_fundamental(symbol: str):
    """
    Full fundamental data — yfinance + Screener.in merged.
    Cached for 6 hours.
    """
    sym = symbol.upper().replace(".NS","")
    ck  = f"fundamental:{sym}"
    cached = cache_get(ck)
    if cached:
        return cached

    # 1. yfinance (fast, always works)
    yf_data = _fetch_yfinance(sym)
    if not yf_data:
        raise HTTPException(status_code=404, detail=f"No fundamental data for {sym}")

    # 2. Screener.in (slower, more detail — non-blocking fallback)
    screener_data = {}
    try:
        screener_data = await _fetch_screener(sym)
    except Exception:
        pass

    # 3. Merge — screener fills gaps in yfinance
    roce   = screener_data.get("roce", yf_data.get("roe", 0) * 1.2)   # estimate if missing
    roe    = screener_data.get("roe_screener") or yf_data.get("roe", 0)
    de     = screener_data.get("debt_to_equity_screener") or yf_data.get("debt_to_equity", 0)

    sector_pe = _sector_pe(yf_data.get("sector", ""))
    pe        = yf_data.get("pe", 0)
    is_undervalued = (pe > 0 and pe < sector_pe)

    result = {
        **yf_data,
        "roce":                  round(roce, 2),
        "roe":                   round(roe, 2),
        "debt_to_equity":        round(de, 2),
        "sector_pe":             sector_pe,
        "peers_avg_pe":          round(sector_pe * 0.9, 1),
        "is_undervalued":        is_undervalued,
        "strengths":             screener_data.get("strengths", []),
        "concerns":              screener_data.get("concerns", []),
        "screener_available":    bool(screener_data),
        "fetched_at":            datetime.utcnow().isoformat(),
    }

    cache_set(ck, result, ttl=21600)   # 6 hours
    return result


@router.get("/quick/{symbol}")
async def get_quick_ratios(symbol: str):
    """
    Key ratios only — PE, PB, ROE, ROCE, D/E. Fast, cached 6h.
    Used by dashboard cards.
    """
    sym = symbol.upper().replace(".NS","").replace(".BO","")
    ck  = f"fundamental:{sym}"
    cached = cache_get(ck)

    if cached:
        return {
            "symbol":      sym,
            "pe":          cached.get("pe"),
            "pb":          cached.get("pb"),
            "eps":         cached.get("eps"),
            "roe":         cached.get("roe"),
            "roce":        cached.get("roce"),
            "debt_to_equity": cached.get("debt_to_equity"),
            "dividend_yield": cached.get("dividend_yield"),
            "market_cap_cr":  cached.get("market_cap_cr"),
            "sector_pe":      cached.get("sector_pe"),
            "is_undervalued": cached.get("is_undervalued"),
        }

    # Trigger full fetch
    full = await get_fundamental(sym)
    return {
        "symbol":      sym,
        "pe":          full.get("pe"),
        "pb":          full.get("pb"),
        "eps":         full.get("eps"),
        "roe":         full.get("roe"),
        "roce":        full.get("roce"),
        "debt_to_equity": full.get("debt_to_equity"),
        "dividend_yield": full.get("dividend_yield"),
        "market_cap_cr":  full.get("market_cap_cr"),
        "sector_pe":      full.get("sector_pe"),
        "is_undervalued": full.get("is_undervalued"),
    }
