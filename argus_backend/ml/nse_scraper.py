"""
ARGUS NSE Scraper
==================
Fetches live options chain data from NSE India website (FREE, no API key).
Works on any machine inside India.

Data fetched:
  - Full options chain (all strikes, all expiries)
  - Put-Call Ratio (PCR)
  - Max Pain price
  - OI buildup signals (Long buildup / Short buildup / Unwinding)
  - Implied Volatility (IV) percentile
  - Top OI concentration strikes

NSE blocks non-Indian IPs, so on a server outside India this returns
graceful fallback values. On your Windows machine in India it works perfectly.
"""

import requests
import time
import logging
import numpy as np
from datetime import datetime, timedelta
from typing import Optional

logger = logging.getLogger("argus.nse")

# ─── NSE session with proper browser headers ──────────────────────────────────
NSE_HEADERS = {
    "User-Agent":      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                       "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept":          "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate, br",
    "Connection":      "keep-alive",
    "Referer":         "https://www.nseindia.com/",
    "sec-ch-ua":       '"Chromium";v="124", "Google Chrome";v="124"',
    "sec-ch-ua-mobile":"?0",
    "sec-fetch-dest":  "empty",
    "sec-fetch-mode":  "cors",
    "sec-fetch-site":  "same-origin",
    "X-Requested-With":"XMLHttpRequest",
}

# ─── Symbol mapping: ARGUS symbol → NSE options chain symbol ──────────────────
NSE_FNO_SYMBOLS = {
    "^NSEI":     ("NIFTY",    "indices"),
    "^NSEBANK":  ("BANKNIFTY","indices"),
    "^BSESN":    ("SENSEX",   "indices"),
    "^NSMIDCP":  ("MIDCPNIFTY","indices"),
    # Stocks
    "RELIANCE":  ("RELIANCE", "equities"),
    "TCS":       ("TCS",      "equities"),
    "INFY":      ("INFY",     "equities"),
    "HDFCBANK":  ("HDFCBANK", "equities"),
    "ICICIBANK": ("ICICIBANK","equities"),
    "SBIN":      ("SBIN",     "equities"),
    "WIPRO":     ("WIPRO",    "equities"),
    "AXISBANK":  ("AXISBANK", "equities"),
    "KOTAKBANK": ("KOTAKBANK","equities"),
    "LT":        ("LT",       "equities"),
    "BAJFINANCE":("BAJFINANCE","equities"),
    "MARUTI":    ("MARUTI",   "equities"),
    "TATAMOTORS":("TATAMOTORS","equities"),
    "TATASTEEL": ("TATASTEEL","equities"),
    "HCLTECH":   ("HCLTECH",  "equities"),
    "SUNPHARMA": ("SUNPHARMA","equities"),
    "TITAN":     ("TITAN",    "equities"),
    "ULTRACEMCO":("ULTRACEMCO","equities"),
    "ADANIENT":  ("ADANIENT", "equities"),
    "WAAREEENER":("WAAREEENER","equities"),
    "ONGC":      ("ONGC",     "equities"),
    "POWERGRID": ("POWERGRID","equities"),
    "NTPC":      ("NTPC",     "equities"),
    "COALINDIA": ("COALINDIA","equities"),
    "HINDALCO":  ("HINDALCO", "equities"),
    "JSWSTEEL":  ("JSWSTEEL", "equities"),
}

# ─── Cache ────────────────────────────────────────────────────────────────────
_oi_cache: dict = {}
_oi_ts:    dict = {}
OI_CACHE_TTL = 900   # 15 minutes

# ─── Fallback values (used when NSE is unreachable) ───────────────────────────
FALLBACK = {
    "pcr":                 1.0,
    "pcr_signal":          "NEUTRAL",
    "max_pain":            0.0,
    "max_pain_dist_pct":   0.0,
    "iv_percentile":       50.0,
    "total_call_oi":       0,
    "total_put_oi":        0,
    "oi_signal":           "NEUTRAL",
    "oi_buildup":          "UNKNOWN",
    "top_call_strike":     0.0,
    "top_put_strike":      0.0,
    "resistance_oi":       0.0,
    "support_oi":          0.0,
    "call_oi_change":      0,
    "put_oi_change":       0,
    "underlying_price":    0.0,
    "expiry_date":         "",
    "data_available":      False,
    "error":               None,
}


class NSEScraper:
    """
    Fetches and parses NSE India options chain data.
    All methods return graceful fallbacks if NSE is unreachable.
    """

    def __init__(self):
        self.session = requests.Session()
        self.session.headers.update(NSE_HEADERS)
        self._session_valid = False

    def _init_session(self) -> bool:
        """Hit NSE homepage to get cookies. Must be done before API calls."""
        try:
            r = self.session.get("https://www.nseindia.com/", timeout=8)
            if r.status_code == 200:
                self._session_valid = True
                time.sleep(0.5)
                return True
            logger.debug(f"[NSE] Homepage returned {r.status_code}")
            return False
        except Exception as e:
            logger.debug(f"[NSE] Session init failed: {e}")
            return False

    def _get_nse_symbol(self, symbol: str) -> tuple[str, str]:
        """
        Returns (nse_symbol, type) where type is 'indices' or 'equities'.
        For unknown symbols defaults to equities.
        """
        s = symbol.upper().strip().replace(".NS", "").replace(".BO", "")
        if s in NSE_FNO_SYMBOLS:
            return NSE_FNO_SYMBOLS[s]
        # Handle index symbols
        if s in ("^NSEI", "NIFTY50", "NIFTY"):   return ("NIFTY",     "indices")
        if s in ("^NSEBANK", "BANKNIFTY"):        return ("BANKNIFTY", "indices")
        if s in ("^BSESN", "SENSEX"):             return ("SENSEX",    "indices")
        return (s, "equities")

    def _fetch_option_chain(self, nse_sym: str, sym_type: str) -> Optional[dict]:
        """Fetch raw options chain JSON from NSE."""
        if not self._session_valid:
            if not self._init_session():
                return None
        url = (
            f"https://www.nseindia.com/api/option-chain-indices?symbol={nse_sym}"
            if sym_type == "indices"
            else f"https://www.nseindia.com/api/option-chain-equities?symbol={nse_sym}"
        )
        try:
            r = self.session.get(url, timeout=10)
            if r.status_code == 200:
                return r.json()
            elif r.status_code == 401:
                # Session expired — reinit and retry once
                self._session_valid = False
                if self._init_session():
                    r2 = self.session.get(url, timeout=10)
                    if r2.status_code == 200:
                        return r2.json()
            logger.debug(f"[NSE] {nse_sym} returned {r.status_code}")
            return None
        except Exception as e:
            logger.debug(f"[NSE] Fetch failed for {nse_sym}: {e}")
            return None

    def get_oi_data(self, symbol: str) -> dict:
        """
        Main method. Returns full OI analysis dict.
        Always returns a dict (fallback if NSE unreachable).
        """
        sym_key = symbol.upper().strip().replace(".NS","").replace(".BO","")

        # Cache check
        if sym_key in _oi_cache:
            age = time.time() - _oi_ts.get(sym_key, 0)
            if age < OI_CACHE_TTL:
                logger.debug(f"[NSE] Cache hit for {sym_key} (age {age:.0f}s)")
                return _oi_cache[sym_key]

        nse_sym, sym_type = self._get_nse_symbol(sym_key)
        raw = self._fetch_option_chain(nse_sym, sym_type)

        if raw is None:
            fallback = dict(FALLBACK)
            fallback["error"] = "NSE unreachable (may be outside India or market closed)"
            return fallback

        try:
            result = self._parse_option_chain(raw, sym_key)
        except Exception as e:
            logger.warning(f"[NSE] Parse error for {sym_key}: {e}")
            fallback = dict(FALLBACK)
            fallback["error"] = f"Parse error: {str(e)}"
            return fallback

        # Cache result
        _oi_cache[sym_key]  = result
        _oi_ts[sym_key]     = time.time()
        return result

    def _parse_option_chain(self, raw: dict, symbol: str) -> dict:
        """Parse NSE options chain JSON into useful signals."""
        records     = raw.get("records", {})
        data        = records.get("data", [])
        expiries    = records.get("expiryDates", [])
        underlying  = float(records.get("underlyingValue", 0) or 0)

        if not data or not expiries:
            return {**FALLBACK, "error": "Empty options chain data"}

        # Use nearest expiry
        nearest_expiry = expiries[0]

        # Filter to nearest expiry
        expiry_data = [d for d in data if d.get("expiryDate","") == nearest_expiry]
        if not expiry_data:
            expiry_data = data   # fallback: use all

        # ── Aggregate OI ─────────────────────────────────────────────────────
        total_call_oi = 0; total_put_oi  = 0
        call_oi_change= 0; put_oi_change = 0
        strikes_ce: dict = {}   # strike → CE OI
        strikes_pe: dict = {}   # strike → PE OI
        iv_list: list   = []

        for item in expiry_data:
            strike = float(item.get("strikePrice", 0))
            ce = item.get("CE", {})
            pe = item.get("PE", {})

            if ce:
                ce_oi  = int(ce.get("openInterest", 0) or 0)
                ce_chg = int(ce.get("changeinOpenInterest", 0) or 0)
                ce_iv  = float(ce.get("impliedVolatility", 0) or 0)
                total_call_oi    += ce_oi
                call_oi_change   += ce_chg
                strikes_ce[strike]= ce_oi
                if ce_iv > 0:
                    iv_list.append(ce_iv)

            if pe:
                pe_oi  = int(pe.get("openInterest", 0) or 0)
                pe_chg = int(pe.get("changeinOpenInterest", 0) or 0)
                pe_iv  = float(pe.get("impliedVolatility", 0) or 0)
                total_put_oi    += pe_oi
                put_oi_change   += pe_chg
                strikes_pe[strike]= pe_oi
                if pe_iv > 0:
                    iv_list.append(pe_iv)

        # ── PCR ───────────────────────────────────────────────────────────────
        pcr = round(total_put_oi / max(total_call_oi, 1), 3)
        if pcr > 1.3:       pcr_signal = "BEARISH"    # puts >> calls = fear
        elif pcr > 0.9:     pcr_signal = "NEUTRAL"
        else:               pcr_signal = "BULLISH"    # calls >> puts = greed

        # ── Max Pain ─────────────────────────────────────────────────────────
        all_strikes = sorted(set(list(strikes_ce.keys()) + list(strikes_pe.keys())))
        max_pain_price = 0.0
        if all_strikes:
            pain_values = []
            for s in all_strikes:
                call_pain = sum(max(0, s - k) * oi for k, oi in strikes_ce.items())
                put_pain  = sum(max(0, k - s) * oi for k, oi in strikes_pe.items())
                pain_values.append(call_pain + put_pain)
            max_pain_idx   = int(np.argmin(pain_values))
            max_pain_price = float(all_strikes[max_pain_idx])

        max_pain_dist = 0.0
        if underlying > 0 and max_pain_price > 0:
            max_pain_dist = round((underlying - max_pain_price) / underlying * 100, 2)

        # ── IV Percentile (simple: current avg IV vs range) ───────────────────
        iv_pct = 50.0
        if iv_list:
            avg_iv  = np.mean(iv_list)
            # Rough IV percentile: normalise against typical range 10–50
            iv_pct  = round(min(max((avg_iv - 10) / 40 * 100, 5), 95), 1)

        # ── Top OI strikes (support/resistance from options) ──────────────────
        top_call_strike = max(strikes_ce, key=strikes_ce.get) if strikes_ce else 0.0
        top_put_strike  = max(strikes_pe, key=strikes_pe.get) if strikes_pe else 0.0

        # Strikes near ATM (within 5%)
        atm_strikes_ce = {k:v for k,v in strikes_ce.items()
                          if underlying > 0 and abs(k-underlying)/underlying < 0.05}
        atm_strikes_pe = {k:v for k,v in strikes_pe.items()
                          if underlying > 0 and abs(k-underlying)/underlying < 0.05}
        resistance_oi = float(max(atm_strikes_ce.values())) if atm_strikes_ce else float(total_call_oi)
        support_oi    = float(max(atm_strikes_pe.values())) if atm_strikes_pe else float(total_put_oi)

        # ── OI buildup signal ─────────────────────────────────────────────────
        # Price up + call OI up   = Long buildup  (bullish)
        # Price up + put OI up    = Short covering (mild bullish)
        # Price down + put OI up  = Short buildup  (bearish)
        # Price down + call OI down= Long unwinding (bearish)
        if call_oi_change > 0 and put_oi_change < 0:
            oi_buildup = "CALL_BUILDUP"
            oi_signal  = "BULLISH"
        elif put_oi_change > 0 and call_oi_change < 0:
            oi_buildup = "PUT_BUILDUP"
            oi_signal  = "BEARISH"
        elif call_oi_change > 0 and put_oi_change > 0:
            oi_buildup = "BOTH_ADDING"
            oi_signal  = "NEUTRAL"
        elif call_oi_change < 0 and put_oi_change < 0:
            oi_buildup = "BOTH_UNWINDING"
            oi_signal  = "NEUTRAL"
        else:
            oi_buildup = "STABLE"
            oi_signal  = "NEUTRAL"

        return {
            "pcr":               pcr,
            "pcr_signal":        pcr_signal,
            "max_pain":          max_pain_price,
            "max_pain_dist_pct": max_pain_dist,
            "iv_percentile":     iv_pct,
            "total_call_oi":     total_call_oi,
            "total_put_oi":      total_put_oi,
            "call_oi_change":    call_oi_change,
            "put_oi_change":     put_oi_change,
            "oi_signal":         oi_signal,
            "oi_buildup":        oi_buildup,
            "top_call_strike":   top_call_strike,
            "top_put_strike":    top_put_strike,
            "resistance_oi":     resistance_oi,
            "support_oi":        support_oi,
            "underlying_price":  underlying,
            "expiry_date":       nearest_expiry,
            "data_available":    True,
            "error":             None,
        }


# ── Module-level singleton ────────────────────────────────────────────────────
_scraper: Optional[NSEScraper] = None

def get_scraper() -> NSEScraper:
    global _scraper
    if _scraper is None:
        _scraper = NSEScraper()
    return _scraper

def get_oi_features(symbol: str) -> dict:
    """
    Top-level function used by the ML engine.
    Returns OI data or fallback dict — never raises.
    """
    try:
        return get_scraper().get_oi_data(symbol)
    except Exception as e:
        logger.debug(f"[NSE] get_oi_features error: {e}")
        fallback = dict(FALLBACK)
        fallback["error"] = str(e)
        return fallback
