"""
ARGUS ML Engine v5 - Lean Ensemble
===================================
Models per horizon:

SHORT-TERM (1W / 1M / 3M / 6M):
  1. XGBoost       - 70% weight
  2. Random Forest - 30% weight

LONG-TERM (1Y / 2Y / 3Y):
  1. XGBoost          - 65% weight
  2. Trend Forecaster - 35% weight

Binary labels: 1 = BULLISH, 0 = BEARISH
Ambiguous forward returns are excluded from training.
Walk-forward time-series cross-validation with a lookahead gap.
"""

import numpy as np
import pandas as pd
import yfinance as yf
import warnings, logging, time
from datetime import datetime
from typing import Optional

warnings.filterwarnings("ignore")
logger = logging.getLogger("argus.ml")

try:
    from ml.artifact_store import active_artifact
except Exception:
    active_artifact = None

# ── sklearn ────────────────────────────────────────────────────────────────────
try:
    from sklearn.model_selection import TimeSeriesSplit
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.linear_model import Ridge
    from sklearn.metrics import accuracy_score, f1_score, roc_auc_score
    from sklearn.preprocessing import StandardScaler
    SKL_OK = True
except ImportError as e:
    SKL_OK = False; SKL_ERR = str(e)

# ── XGBoost ────────────────────────────────────────────────────────────────────
try:
    from xgboost import XGBClassifier
    XGB_OK = True
except ImportError as e:
    XGB_OK = False; XGB_ERR = str(e)

try:
    import tensorflow as tf
    from tensorflow.keras.callbacks import EarlyStopping
    from tensorflow.keras.layers import LSTM, Dense, Dropout
    from tensorflow.keras.models import Sequential
    TF_OK = True
except ImportError as e:
    TF_OK = False; TF_ERR = str(e)

ML_AVAILABLE = SKL_OK and XGB_OK

# ─────────────────────────────────────────────────────────────────────────────
# Horizon config
# ─────────────────────────────────────────────────────────────────────────────
HORIZON_CONFIG = {
    "1W": {"days": 5,   "mode": "short", "label": "1 Week",   "threshold": 0.020},
    "1M": {"days": 20,  "mode": "short", "label": "1 Month",  "threshold": 0.030},
    "3M": {"days": 63,  "mode": "short", "label": "3 Months", "threshold": 0.050},
    "6M": {"days": 126, "mode": "short", "label": "6 Months", "threshold": 0.070},
    "1Y": {"days": 252, "mode": "long",  "label": "1 Year",   "threshold": 0.100},
    "2Y": {"days": 504, "mode": "long",  "label": "2 Years",  "threshold": 0.150},
    "3Y": {"days": 756, "mode": "long",  "label": "3 Years",  "threshold": 0.200},
    "5Y": {"days": 1260,"mode": "long",  "label": "5 Years",  "threshold": 0.300},
}

INTRADAY_CONFIG = {
    "TODAY": {"bars": 18, "label": "Today", "threshold": 0.0025, "period": "60d", "interval": "5m"},
    "TOMORROW": {"bars": 75, "label": "Tomorrow", "threshold": 0.0040, "period": "60d", "interval": "5m"},
}

# Short-term weights: XGB / RF
SHORT_WEIGHTS = {"xgb": 0.70, "rf": 0.30}
# Long-term weights: XGB / Trend
LONG_WEIGHTS  = {"xgb": 0.65, "trend": 0.35}

# ─────────────────────────────────────────────────────────────────────────────
# Global macro data (cached 1 hour)
# ─────────────────────────────────────────────────────────────────────────────
MACRO_TICKERS = {
    "sp500": "^GSPC", "nasdaq": "^IXIC", "dow": "^DJI",
    "vix":   "^VIX",  "nikkei": "^N225", "hangseng": "^HSI",
    "dax":   "^GDAXI","gold":   "GC=F",  "crude":    "CL=F",
    "usdinr":"INR=X", "dxy":    "DX-Y.NYB","tnx":    "^TNX",
    "btc":   "BTC-USD",
}
_macro_cache: dict = {}
_macro_ts:    float = 0.0

def get_macro_features() -> dict:
    global _macro_cache, _macro_ts
    if _macro_cache and (time.time() - _macro_ts) < 3600:
        return _macro_cache
    result = {}
    for name, sym in MACRO_TICKERS.items():
        try:
            df = yf.Ticker(sym).history(period="35d", interval="1d")
            if len(df) >= 2:
                result[f"macro_{name}_ret30"] = float(df["Close"].pct_change(len(df)-1).iloc[-1])
                result[f"macro_{name}_last"]  = float(df["Close"].iloc[-1])
                result[f"macro_{name}_vol"]   = float(df["Close"].pct_change().std())
        except Exception:
            pass
    _macro_cache = result; _macro_ts = time.time()
    logger.info(f"[Macro] {len(result)//3} indicators loaded")
    return result

# ─────────────────────────────────────────────────────────────────────────────
# Fundamental data
# ─────────────────────────────────────────────────────────────────────────────
def get_fundamental_features(symbol: str) -> dict:
    result = {}
    try:
        sym = symbol if (symbol.startswith("^") or symbol.endswith((".NS",".BO"))) \
              else f"{symbol}.NS"
        info = yf.Ticker(sym).info
        mapping = {
            "fund_pe":     "trailingPE",      "fund_pb":    "priceToBook",
            "fund_roe":    "returnOnEquity",   "fund_de":    "debtToEquity",
            "fund_pm":     "profitMargins",    "fund_rg":    "revenueGrowth",
            "fund_dy":     "dividendYield",    "fund_beta":  "beta",
            "fund_eps":    "trailingEps",      "fund_peg":   "pegRatio",
        }
        for feat_key, info_key in mapping.items():
            v = info.get(info_key)
            if v is not None and isinstance(v, (int, float)) and not np.isnan(float(v)):
                result[feat_key] = float(v)
        hi = info.get("fiftyTwoWeekHigh"); lo = info.get("fiftyTwoWeekLow")
        price = info.get("currentPrice") or info.get("regularMarketPrice")
        if hi and lo and price and (hi-lo) > 0:
            result["fund_52w_pos"] = (price-lo)/(hi-lo)
        mc = info.get("marketCap")
        if mc and mc > 0:
            result["fund_mktcap_log"] = float(np.log10(mc))
    except Exception as e:
        logger.debug(f"[Fund] {symbol}: {e}")
    return result

# ─────────────────────────────────────────────────────────────────────────────
# News sentiment (keyword FinBERT-lite)
# ─────────────────────────────────────────────────────────────────────────────
BULL = {"surge","rally","jump","gain","rise","growth","strong","beat","record",
        "bullish","positive","upgrade","buy","profit","outperform","breakout",
        "recover","expand","boost","soar","high","win","robust","optimistic"}
BEAR = {"fall","drop","crash","loss","decline","weak","miss","cut","sell",
        "bearish","negative","downgrade","risk","concern","warning","probe",
        "penalty","fine","lawsuit","fraud","debt","down","trouble","fear","loss"}

def get_news_sentiment(symbol: str) -> float:
    try:
        sym = symbol if symbol.startswith("^") or symbol.endswith((".NS",".BO")) \
              else f"{symbol}.NS"
        news = yf.Ticker(sym).news or []
        scores = []
        for item in news[:20]:
            title = (item.get("title") or "").lower()
            words = set(title.split())
            b = len(words & BULL); be = len(words & BEAR)
            if b+be > 0:
                scores.append((b-be)/(b+be))
        return float(np.mean(scores)) if scores else 0.0
    except:
        return 0.0

# ─────────────────────────────────────────────────────────────────────────────
# Technical indicator helpers — all use min_periods so new stocks work
# ─────────────────────────────────────────────────────────────────────────────
def _ema(s, n):   return s.ewm(span=n, adjust=False).mean()
def _rsi(c, p=14):
    d=c.diff(); g=d.clip(lower=0).rolling(p,min_periods=1).mean()
    l=(-d.clip(upper=0)).rolling(p,min_periods=1).mean()
    return 100-(100/(1+g/l.replace(0,np.nan)))
def _atr(df,p=14):
    h,l,c=df["High"],df["Low"],df["Close"]
    tr=pd.concat([h-l,(h-c.shift()).abs(),(l-c.shift()).abs()],axis=1).max(axis=1)
    return tr.rolling(p,min_periods=1).mean()
def _adx(df,p=14):
    h,l,c=df["High"],df["Low"],df["Close"]
    pdm=h.diff().clip(lower=0); ndm=(-l.diff()).clip(lower=0)
    atr=_atr(df,p)
    pdi=100*pdm.rolling(p,min_periods=1).mean()/atr.replace(0,np.nan)
    ndi=100*ndm.rolling(p,min_periods=1).mean()/atr.replace(0,np.nan)
    dx=100*(pdi-ndi).abs()/(pdi+ndi).replace(0,np.nan)
    return dx.rolling(p,min_periods=1).mean()
def _obv(df):
    return (np.sign(df["Close"].diff())*df["Volume"]).fillna(0).cumsum()
def _stoch(df,p=14):
    lo=df["Low"].rolling(p,min_periods=1).min()
    hi=df["High"].rolling(p,min_periods=1).max()
    return 100*(df["Close"]-lo)/(hi-lo+1e-9)
def _cmf(df,p=20):
    mfm=((df["Close"]-df["Low"])-(df["High"]-df["Close"]))/(df["High"]-df["Low"]+1e-9)
    return (mfm*df["Volume"]).rolling(p,min_periods=1).sum()/df["Volume"].rolling(p,min_periods=1).sum()
def _williams(df,p=14):
    hi=df["High"].rolling(p,min_periods=1).max()
    lo=df["Low"].rolling(p,min_periods=1).min()
    return -100*(hi-df["Close"])/(hi-lo+1e-9)
def _supertrend(df,p=10,m=3.0):
    atr=_atr(df,p); hl2=(df["High"]+df["Low"])/2
    upper=hl2+m*atr; lower=hl2-m*atr
    direction=pd.Series(1,index=df.index)
    for i in range(1,len(df)):
        if df["Close"].iloc[i]>upper.iloc[i-1]:   direction.iloc[i]=1
        elif df["Close"].iloc[i]<lower.iloc[i-1]: direction.iloc[i]=-1
        else:                                       direction.iloc[i]=direction.iloc[i-1]
    return direction

def _normalise_dates(index):
    dates=pd.to_datetime(index)
    if getattr(dates,"tz",None) is not None:
        dates=dates.tz_localize(None)
    return dates.normalize()

def _add_market_regime_features(feat: pd.DataFrame, close: pd.Series) -> None:
    """Add historical benchmark features without broadcasting today's market state."""
    try:
        start=(close.index.min()-pd.Timedelta(days=400)).strftime("%Y-%m-%d")
        end=(close.index.max()+pd.Timedelta(days=1)).strftime("%Y-%m-%d")
        nifty=yf.Ticker("^NSEI").history(start=start,end=end,interval="1d")
        if nifty.empty:
            return
        nifty_close=nifty["Close"].copy()
        nifty_close.index=_normalise_dates(nifty_close.index)
        nifty_close=nifty_close[~nifty_close.index.duplicated(keep="last")]
        target_dates=_normalise_dates(close.index)
        nifty_close=nifty_close.reindex(target_dates,method="ffill")
        nifty_close.index=close.index
        ma50=nifty_close.rolling(50,min_periods=20).mean()
        ma200=nifty_close.rolling(200,min_periods=50).mean()
        feat["nifty_ret_5d"]=nifty_close.pct_change(5)
        feat["nifty_ret_20d"]=nifty_close.pct_change(20)
        feat["nifty_above_ma50"]=(nifty_close>ma50).astype(float)
        feat["nifty_regime"]=(nifty_close>ma200).astype(float)
        feat["relative_strength_20d"]=close.pct_change(20)-feat["nifty_ret_20d"]
    except Exception as exc:
        logger.debug(f"[ML] NIFTY regime features skipped: {exc}")

# ─────────────────────────────────────────────────────────────────────────────
# Trend Forecaster — Prophet-equivalent (STL + Fourier seasonality)
# Used as the "Prophet" model in the long-term engine
# ─────────────────────────────────────────────────────────────────────────────
def trend_forecast_signal(close: pd.Series, lookahead: int) -> float:
    """
    Returns probability (0-1) that price will be higher after `lookahead` days.
    Uses:
      1. Linear trend slope of past 252 days
      2. Fourier seasonality components (annual + quarterly cycles)
      3. Momentum (6-month return)
      4. Mean-reversion signal (distance from 200d MA)
    Returns bullish probability (0.0 - 1.0)
    """
    try:
        n = len(close)
        w = min(252, n)
        c = close.iloc[-w:].values.astype(float)
        t = np.arange(len(c))

        # Linear trend
        slope, intercept = np.polyfit(t, c, 1)
        trend_pct = slope * lookahead / c[-1]

        # Fourier seasonality — annual (252d) and quarterly (63d) cycles
        T_annual = 252.0; T_quarter = 63.0
        cos_a = np.cos(2*np.pi*t/T_annual)
        sin_a = np.sin(2*np.pi*t/T_annual)
        cos_q = np.cos(2*np.pi*t/T_quarter)
        sin_q = np.sin(2*np.pi*t/T_quarter)
        X = np.column_stack([np.ones(len(t)), t, cos_a, sin_a, cos_q, sin_q])
        try:
            coeffs = np.linalg.lstsq(X, c, rcond=None)[0]
            future_t = np.array([[1, len(c)+lookahead,
                                  np.cos(2*np.pi*(len(c)+lookahead)/T_annual),
                                  np.sin(2*np.pi*(len(c)+lookahead)/T_annual),
                                  np.cos(2*np.pi*(len(c)+lookahead)/T_quarter),
                                  np.sin(2*np.pi*(len(c)+lookahead)/T_quarter)]])
            forecast_pct = (coeffs @ future_t[0] - c[-1]) / c[-1]
        except:
            forecast_pct = trend_pct

        # 6-month momentum
        mom = float(close.pct_change(min(126, n//2)).iloc[-1]) if n > 30 else 0.0

        # Mean-reversion: distance from 200d MA
        ma200 = float(close.rolling(min(200,n),min_periods=20).mean().iloc[-1])
        mr_signal = (ma200 - float(close.iloc[-1])) / float(close.iloc[-1])

        # Combine signals into a probability
        score = (
            np.clip(trend_pct * 3,    -1, 1) * 0.35 +
            np.clip(forecast_pct * 2, -1, 1) * 0.30 +
            np.clip(mom * 2,          -1, 1) * 0.20 +
            np.clip(mr_signal * 2,    -1, 1) * 0.15
        )
        # Convert score (-1 to 1) → probability (0 to 1) via sigmoid
        prob = float(1 / (1 + np.exp(-score * 4)))
        return float(np.clip(prob, 0.05, 0.95))
    except Exception as e:
        logger.debug(f"[TrendForecast] {e}")
        return 0.5

# ─────────────────────────────────────────────────────────────────────────────
# Feature engineering — 59 features
# ─────────────────────────────────────────────────────────────────────────────
def build_features(df: pd.DataFrame, mode: str = "short",
                   macro: dict = None, fund: dict = None,
                   sentiment: float = 0.0) -> pd.DataFrame:
    c,v,h,l,o = df["Close"],df["Volume"],df["High"],df["Low"],df["Open"]
    feat = pd.DataFrame(index=df.index)

    # Returns
    for n in [1,2,3,5,10,20]:
        feat[f"ret_{n}d"]    = c.pct_change(n)
        feat[f"logret_{n}d"] = np.log(c/c.shift(n))

    # Volatility
    for n in [5,10,20]:
        feat[f"vol_{n}d"]   = c.pct_change().rolling(n,min_periods=2).std()
        feat[f"range_{n}d"] = (h.rolling(n,min_periods=1).max()-l.rolling(n,min_periods=1).min())/c

    # RSI (3 periods)
    for p in [7,14,21]:
        feat[f"rsi_{p}"] = _rsi(c,p)
    feat["rsi_mom"] = feat["rsi_14"]-feat["rsi_14"].shift(5)

    # MACD
    ml=_ema(c,12)-_ema(c,26); ms=_ema(ml,9)
    feat["macd"]=ml; feat["macd_sig"]=ms; feat["macd_hist"]=ml-ms
    feat["macd_cross"]=(ml>ms).astype(int)

    # Bollinger
    bm=c.rolling(20,min_periods=5).mean(); bs=c.rolling(20,min_periods=5).std()
    feat["bb_pct_b"]=(c-bm+2*bs)/(4*bs+1e-9); feat["bb_width"]=(4*bs)/(bm+1e-9)
    feat["bb_squeeze"]=(feat["bb_width"]<feat["bb_width"].rolling(20,min_periods=5).mean()).astype(int)

    # EMA ratios
    for span in [9,21,50,200]:
        feat[f"ema{span}_r"]=c/_ema(c,span)-1
    feat["ema_golden"]=(_ema(c,21)>_ema(c,50)).astype(int)
    feat["ema_price"]=(c>_ema(c,21)).astype(int)

    # Stochastic, ADX, ATR
    sk=_stoch(df,14)
    feat["stoch_k"]=sk; feat["stoch_d"]=sk.rolling(3,min_periods=1).mean()
    feat["adx"]=_adx(df,14); feat["atr_pct"]=_atr(df,14)/c

    # OBV, CMF, Williams, Supertrend
    obv=_obv(df)
    feat["obv_r"]=obv/_ema(obv,20)-1; feat["obv_bull"]=(obv>obv.shift(5)).astype(int)
    feat["cmf"]=_cmf(df,20); feat["williams_r"]=_williams(df,14)
    feat["supertrend"]=_supertrend(df,10,3.0)

    # Volume
    feat["vol_r20"]=v/v.rolling(20,min_periods=3).mean()
    feat["vol_surge"]=(feat["vol_r20"]>2.0).astype(int)

    # Candlestick patterns
    body=(c-o).abs(); candle=(h-l+1e-9)
    feat["body_ratio"]=body/candle
    feat["upper_wick"]=(h-c.combine(o,max))/candle
    feat["lower_wick"]=(c.combine(o,min)-l)/candle
    feat["is_bull_c"]=(c>o).astype(int)
    feat["doji"]=(body<0.1*candle).astype(int)
    feat["hammer"]=((feat["lower_wick"]>2*feat["body_ratio"])&(feat["upper_wick"]<0.3)).astype(int)
    feat["engulf_bull"]=((c>o)&(c.shift(1)<o.shift(1))&(c>o.shift(1))&(o<c.shift(1))).astype(int)

    # Gap
    feat["gap_up"]=(o>c.shift(1)*1.005).astype(int)
    feat["gap_down"]=(o<c.shift(1)*0.995).astype(int)

    # Pivot distance
    pivot=(h.shift(1)+l.shift(1)+c.shift(1))/3
    feat["pivot_dist"]=(c-pivot)/(pivot+1e-9)

    # 52-week position
    feat["w52_high_r"]=c/h.rolling(120,min_periods=20).max()
    feat["w52_low_r"]=c/l.rolling(120,min_periods=20).min()

    # Live sentiment, macro, and fundamental snapshots are response context only.
    # Broadcasting today's values across old rows would teach the model fake history.
    _add_market_regime_features(feat,c)

    return feat.replace([np.inf,-np.inf],np.nan)

def build_labels(close: pd.Series, lookahead: int, threshold: float) -> pd.Series:
    future_ret=close.pct_change(lookahead).shift(-lookahead)
    labels=pd.Series(np.nan,index=close.index,dtype=float)
    labels[future_ret>threshold]=1.0
    labels[future_ret<-threshold]=0.0
    return labels


def build_training_frame(
    features: pd.DataFrame,
    close: pd.Series,
    lookahead: int,
    threshold: float,
    min_rows: int = 50,
) -> tuple[pd.DataFrame, float, str]:
    """
    Build a classifier-ready training frame.

    The first pass keeps the strict ARGUS label rule:
    bullish above +threshold, bearish below -threshold, ambiguous rows dropped.
    Some long-horizon stocks trend so strongly that strict labels contain only
    one class. In that case, progressively relax the threshold, then use a
    median forward-return split as the final non-fabricated fallback.
    """
    attempts = [threshold, threshold * 0.75, threshold * 0.50, threshold * 0.25, threshold * 0.10, 0.0]
    best = pd.DataFrame()
    best_threshold = threshold
    best_strategy = "strict"

    for i, candidate_threshold in enumerate(attempts):
        labels = build_labels(close, lookahead, candidate_threshold)
        combined = pd.concat([features, labels.rename("label")], axis=1).dropna()
        if len(combined) > len(best):
            best = combined
            best_threshold = candidate_threshold
            best_strategy = "strict" if i == 0 else f"relaxed_{candidate_threshold:.4f}"
        counts = combined["label"].value_counts()
        min_class = int(counts.min()) if len(counts) >= 2 else 0
        min_required = max(10, int(len(combined) * 0.05))
        if len(combined) >= min_rows and combined["label"].nunique() >= 2 and min_class >= min_required:
            return combined, candidate_threshold, best_strategy

    future_ret = close.pct_change(lookahead).shift(-lookahead)
    valid_ret = future_ret.dropna()
    if not valid_ret.empty:
        median_ret = float(valid_ret.median())
        labels = pd.Series(np.nan, index=close.index, dtype=float)
        labels[future_ret > median_ret] = 1.0
        labels[future_ret <= median_ret] = 0.0
        combined = pd.concat([features, labels.rename("label")], axis=1).dropna()
        if len(combined) >= min_rows and combined["label"].nunique() >= 2:
            effective_threshold = max(min(threshold * 0.25, 0.08), 0.001)
            return combined, effective_threshold, f"median_split_{median_ret:.4f}"

    return best, best_threshold, best_strategy


def build_intraday_features(df: pd.DataFrame) -> pd.DataFrame:
    """Intraday feature set built only from historical 5-minute bars."""
    c, v, h, l, o = df["Close"], df["Volume"], df["High"], df["Low"], df["Open"]
    feat = pd.DataFrame(index=df.index)
    for n in [1, 2, 3, 6, 12, 24, 48]:
        feat[f"ret_{n}bar"] = c.pct_change(n)
        min_obs = min(2, n)
        feat[f"range_{n}bar"] = (h.rolling(n, min_periods=min_obs).max() - l.rolling(n, min_periods=min_obs).min()) / c
    for n in [6, 12, 24, 48]:
        feat[f"volatility_{n}bar"] = c.pct_change().rolling(n, min_periods=3).std()
        feat[f"volume_r{n}"] = v / v.rolling(n, min_periods=3).mean()

    feat["rsi_7"] = _rsi(c, 7)
    feat["rsi_14"] = _rsi(c, 14)
    ml = _ema(c, 12) - _ema(c, 26)
    ms = _ema(ml, 9)
    feat["macd"] = ml
    feat["macd_hist"] = ml - ms
    feat["ema9_r"] = c / _ema(c, 9) - 1
    feat["ema21_r"] = c / _ema(c, 21) - 1
    feat["ema50_r"] = c / _ema(c, 50) - 1
    feat["atr_pct"] = _atr(df, 14) / c
    feat["adx"] = _adx(df, 14)
    feat["obv_r"] = _obv(df) / _ema(_obv(df), 20) - 1
    feat["stoch_k"] = _stoch(df, 14)
    feat["williams_r"] = _williams(df, 14)

    typical = (h + l + c) / 3
    day_key = pd.Series(pd.to_datetime(df.index).date, index=df.index)
    pv = typical * v
    feat["vwap_dist"] = c / (pv.groupby(day_key).cumsum() / v.groupby(day_key).cumsum().replace(0, np.nan)) - 1
    feat["minute_of_day"] = pd.to_datetime(df.index).hour * 60 + pd.to_datetime(df.index).minute
    feat["session_progress"] = (feat["minute_of_day"] - 555) / 375
    feat["is_opening"] = (feat["session_progress"] < 0.20).astype(float)
    feat["is_closing"] = (feat["session_progress"] > 0.75).astype(float)

    feat["day_ret"] = c / c.groupby(day_key).transform("first") - 1
    daily_last_close = c.groupby(day_key).last()
    prev_day_close = day_key.map(daily_last_close.shift(1))
    prev_close = prev_day_close.fillna(c.shift(1))
    feat["gap_from_prev"] = o / prev_close - 1
    return feat.replace([np.inf, -np.inf], np.nan)

# ─────────────────────────────────────────────────────────────────────────────
# ─────────────────────────────────────────────────────────────────────────────
# ─────────────────────────────────────────────────────────────────────────────
# Safe CV splits helper
# ─────────────────────────────────────────────────────────────────────────────
def safe_splits(n,gap):
    safe_gap=min(gap,max(1,n//10))
    n_splits=max(2,min(4,(n-2)//(safe_gap+2)))
    return int(n_splits),int(safe_gap)

# ─────────────────────────────────────────────────────────────────────────────
# Individual model trainers — return (cv_proba_on_test, final_model_or_prob)
# ─────────────────────────────────────────────────────────────────────────────

def train_xgboost(X, y, n_splits, safe_gap):
    """XGBoost with walk-forward CV. Returns (cv_probas, final_model)."""
    tscv=TimeSeriesSplit(n_splits=n_splits,gap=safe_gap)
    cv_p,cv_y=[],[]
    for tr,te in tscv.split(X):
        Xtr,Xte=X[tr],X[te]; ytr,yte=y[tr],y[te]
        if len(np.unique(ytr))<2 or len(te)<3: continue
        m=XGBClassifier(n_estimators=300,max_depth=5,learning_rate=0.05,
                        subsample=0.8,colsample_bytree=0.75,min_child_weight=3,
                        gamma=0.1,reg_alpha=0.1,reg_lambda=1.0,
                        scale_pos_weight=max((ytr==0).sum(),1)/max((ytr==1).sum(),1),
                        eval_metric="logloss",random_state=42,verbosity=0)
        m.fit(Xtr,ytr,eval_set=[(Xte,yte)],verbose=False)
        cv_p.extend(m.predict_proba(Xte)[:,1]); cv_y.extend(yte)
    # Final model on all data
    final=XGBClassifier(n_estimators=350,max_depth=5,learning_rate=0.04,
                        subsample=0.8,colsample_bytree=0.75,min_child_weight=3,
                        gamma=0.1,reg_alpha=0.1,reg_lambda=1.0,
                        scale_pos_weight=max((y==0).sum(),1)/max((y==1).sum(),1),
                        eval_metric="logloss",random_state=42,verbosity=0)
    final.fit(X,y)
    return np.array(cv_p),np.array(cv_y),final

def train_random_forest(X, y, n_splits, safe_gap):
    """Random Forest with walk-forward CV."""
    tscv=TimeSeriesSplit(n_splits=n_splits,gap=safe_gap)
    cv_p,cv_y=[],[]
    for tr,te in tscv.split(X):
        Xtr,Xte=X[tr],X[te]; ytr,yte=y[tr],y[te]
        if len(np.unique(ytr))<2 or len(te)<3: continue
        m=RandomForestClassifier(n_estimators=200,max_depth=8,min_samples_leaf=3,
                                  class_weight="balanced",
                                  random_state=42,n_jobs=1)
        m.fit(Xtr,ytr)
        cv_p.extend(m.predict_proba(Xte)[:,1]); cv_y.extend(yte)
    final=RandomForestClassifier(n_estimators=250,max_depth=8,min_samples_leaf=3,
                                  class_weight="balanced",
                                  random_state=42,n_jobs=1)
    final.fit(X,y)
    return np.array(cv_p),np.array(cv_y),final

def _make_lstm_sequences(X, y=None, seq_len=20):
    xs, ys = [], []
    for i in range(seq_len - 1, len(X)):
        xs.append(X[i - seq_len + 1:i + 1])
        if y is not None:
            ys.append(y[i])
    if y is None:
        return np.array(xs, dtype=np.float32)
    return np.array(xs, dtype=np.float32), np.array(ys, dtype=int)

def _build_lstm_model(seq_len, n_features):
    model = Sequential([
        LSTM(32, input_shape=(seq_len, n_features), recurrent_dropout=0.05),
        Dropout(0.15),
        Dense(16, activation="relu"),
        Dense(1, activation="sigmoid"),
    ])
    model.compile(optimizer="adam", loss="binary_crossentropy")
    return model

def train_lstm_signal(X, y, n_splits, safe_gap, seq_len=20):
    """Optional LSTM sequence classifier with walk-forward CV."""
    if not TF_OK or len(X) < seq_len + 80:
        return np.array([]), np.array([]), None
    tf.random.set_seed(42)
    tscv = TimeSeriesSplit(n_splits=n_splits, gap=safe_gap)
    cv_p, cv_y = [], []
    for tr, te in tscv.split(X):
        if len(tr) < seq_len + 30 or len(np.unique(y[tr])) < 2:
            continue
        scaler = StandardScaler()
        Xtr = scaler.fit_transform(X[tr])
        Xall = scaler.transform(X)
        Xtr_seq, ytr_seq = _make_lstm_sequences(Xtr, y[tr], seq_len)
        if len(Xtr_seq) < 30 or len(np.unique(ytr_seq)) < 2:
            continue
        model = _build_lstm_model(seq_len, X.shape[1])
        model.fit(
            Xtr_seq,
            ytr_seq,
            epochs=8,
            batch_size=32,
            verbose=0,
            callbacks=[EarlyStopping(monitor="loss", patience=2, restore_best_weights=True)],
        )
        for idx in te:
            if idx - seq_len + 1 < 0:
                continue
            seq = Xall[idx - seq_len + 1:idx + 1][None, :, :]
            cv_p.append(float(model.predict(seq, verbose=0)[0][0]))
            cv_y.append(int(y[idx]))
    scaler = StandardScaler()
    Xs = scaler.fit_transform(X)
    Xseq, yseq = _make_lstm_sequences(Xs, y, seq_len)
    if len(Xseq) < 30 or len(np.unique(yseq)) < 2:
        return np.array(cv_p), np.array(cv_y), None
    final = _build_lstm_model(seq_len, X.shape[1])
    final.fit(
        Xseq,
        yseq,
        epochs=10,
        batch_size=32,
        verbose=0,
        callbacks=[EarlyStopping(monitor="loss", patience=2, restore_best_weights=True)],
    )
    return np.array(cv_p), np.array(cv_y), {"model": final, "scaler": scaler, "seq_len": seq_len}

def predict_lstm_signal(bundle, X_window):
    if not bundle or len(X_window) < bundle["seq_len"]:
        return None
    Xs = bundle["scaler"].transform(X_window[-bundle["seq_len"]:])
    return float(bundle["model"].predict(Xs[None, :, :], verbose=0)[0][0])

def ridge_meta_stack(model_outputs, final_probs):
    """
    Ridge stacker over model probabilities.
    model_outputs: list of (name, cv_probs, cv_y)
    final_probs: dict name -> today's probability
    """
    usable = [
        (name, np.asarray(probs), np.asarray(labels))
        for name, probs, labels in model_outputs
        if probs is not None and labels is not None and len(probs) >= 20 and len(probs) == len(labels)
    ]
    usable = [item for item in usable if item[0] in final_probs and final_probs[item[0]] is not None]
    if len(usable) < 2:
        return None, np.array([]), []
    n = min(len(probs) for _, probs, _ in usable)
    if n < 20:
        return None, np.array([]), []
    X_meta = np.column_stack([probs[-n:] for _, probs, _ in usable])
    y_meta = usable[0][2][-n:]
    if len(np.unique(y_meta)) < 2:
        return None, np.array([]), []
    stacker = Ridge(alpha=1.0, random_state=42)
    stacker.fit(X_meta, y_meta)
    today = np.array([[final_probs[name] for name, _, _ in usable]])
    p_today = float(np.clip(stacker.predict(today)[0], 0.01, 0.99))
    cv_pred = np.clip(stacker.predict(X_meta), 0.01, 0.99)
    return p_today, cv_pred, [name for name, _, _ in usable]

# ─────────────────────────────────────────────────────────────────────────────
# ─────────────────────────────────────────────────────────────────────────────
# ─────────────────────────────────────────────────────────────────────────────
# Metrics helper
# ─────────────────────────────────────────────────────────────────────────────
def _metrics(y_true, y_proba):
    if len(y_true) == 0:
        return 0.5, 0.5, 0.0
    y_pred=(y_proba>0.5).astype(int)
    acc=float(accuracy_score(y_true,y_pred))
    f1 =float(f1_score(y_true,y_pred,zero_division=0))
    try:    auc=float(roc_auc_score(y_true,y_proba))
    except: auc=0.5
    return acc,auc,f1

# ─────────────────────────────────────────────────────────────────────────────
# Main engine
# ─────────────────────────────────────────────────────────────────────────────
class ARGUSMLEngine:

    def __init__(self):
        if not ML_AVAILABLE:
            msgs=[]
            if not SKL_OK: msgs.append(f"SKL: {SKL_ERR}")
            if not XGB_OK: msgs.append(f"XGB: {XGB_ERR}")
            raise ImportError("ML deps missing.\npip install scikit-learn xgboost\n"+"\n".join(msgs))

    # ── Symbol resolver ───────────────────────────────────────────────────────
    @staticmethod
    def _resolve(symbol: str) -> str:
        s=symbol.upper().strip()
        if s in ("NIFTY50","NIFTY","NSEI"):       return "^NSEI"
        if s in ("SENSEX","BSESN"):               return "^BSESN"
        if s in ("BANKNIFTY","NSEBANK"):           return "^NSEBANK"
        if s in ("NIFTYMIDCAP","MIDCAP"):         return "^NSMIDCP"
        if s in ("NIFTYIT","CNXIT"):              return "^CNXIT"
        if s in ("NIFTYPHARMA","CNXPHARMA"):      return "^CNXPHARMA"
        if s.startswith("^") or s.endswith((".NS",".BO")): return s
        return f"{s}.NS"

    # ── Fetch data ────────────────────────────────────────────────────────────
    def _fetch(self, symbol: str, years: int = 5) -> pd.DataFrame:
        sym=self._resolve(symbol)
        for yrs in [years, max(years-2,2), 2]:
            try:
                df=yf.Ticker(sym).history(period=f"{yrs}y",interval="1d")
                if len(df)>=60:
                    df.index=pd.to_datetime(df.index)
                    return df
            except Exception as e:
                last=e
        raise ValueError(f"No data for '{symbol}'. Check symbol is on NSE/BSE/Index.")

    def _fetch_intraday(self, symbol: str, period: str = "60d", interval: str = "5m") -> pd.DataFrame:
        sym = self._resolve(symbol)
        df = yf.Ticker(sym).history(period=period, interval=interval)
        if df.empty or len(df) < 250:
            raise ValueError(f"Insufficient intraday data for '{symbol}'. Need at least 250 five-minute bars.")
        df.index = pd.to_datetime(df.index)
        return df

    def _serve_artifact(self, symbol: str, horizon_key: str, artifact_rec, payload: dict, df: pd.DataFrame, features: pd.DataFrame) -> dict:
        feat_names = payload["feature_names"]
        latest = features[feat_names].dropna()
        if latest.empty:
            raise ValueError("Artifact feature frame is empty for latest prediction.")
        X_today = latest.iloc[-1:].values.astype(np.float32)
        xgb = payload["models"]["xgb"]
        rf = payload["models"].get("rf")
        xgb_p = float(xgb.predict_proba(X_today)[0][1])
        rf_p = float(rf.predict_proba(X_today)[0][1]) if rf is not None else None
        mode = payload["mode"]
        if mode == "intraday" and rf_p is not None:
            p_bull = xgb_p * 0.65 + rf_p * 0.35
        elif mode == "short" and rf_p is not None:
            p_bull = xgb_p * SHORT_WEIGHTS["xgb"] + rf_p * SHORT_WEIGHTS["rf"]
        elif mode == "long":
            trend_p = trend_forecast_signal(df["Close"], payload["lookahead"])
            p_bull = xgb_p * LONG_WEIGHTS["xgb"] + trend_p * LONG_WEIGHTS["trend"]
        else:
            trend_p = None
            p_bull = xgb_p

        current = float(df["Close"].iloc[-1])
        threshold = payload["threshold"]
        lookahead = payload["lookahead"]
        signal = "BULLISH" if p_bull > 0.5 else "BEARISH"
        confidence = round(max(abs(p_bull - 0.5) * 200, 5.0), 1)
        if p_bull >= 0.62:
            action = "STRONG_BUY"
        elif p_bull >= 0.55:
            action = "BUY"
        elif p_bull <= 0.38:
            action = "STRONG_SELL"
        elif p_bull <= 0.45:
            action = "SELL"
        else:
            action = "NO_TRADE"
        direction = 1 if action in ("BUY", "STRONG_BUY") else -1 if action in ("SELL", "STRONG_SELL") else 0
        vol_ann = float(df["Close"].pct_change().std() * np.sqrt(252)) if len(df) > 30 else 0.2
        target = round(current * (1 + direction * threshold * max(confidence / 100, 0.25) * (1 + vol_ann * 0.4)), 2)
        atr_abs = float(_atr(df, 14).iloc[-1])
        atr_pct = float(df["Close"].pct_change().rolling(14).std().iloc[-1] * 100) or 1.0
        risk = "HIGH" if atr_pct > 3 else "MEDIUM" if atr_pct > 1.5 else "LOW"
        sl = round(current * (1 - 0.07) if signal == "BULLISH" else current * (1 + 0.07), 2)

        fi = getattr(xgb, "feature_importances_", np.zeros(len(feat_names)))
        fi_idx = np.argsort(fi)[::-1][:15]
        feat_imp = [{"feature": feat_names[i], "importance": round(float(fi[i]), 5)} for i in fi_idx]
        metrics = payload.get("metrics", {})
        horizon_label = HORIZON_CONFIG.get(horizon_key, INTRADAY_CONFIG.get(horizon_key, {})).get("label", horizon_key)

        result = {
            "symbol": symbol.upper(),
            "horizon_key": horizon_key,
            "horizon_label": horizon_label,
            "mode": mode,
            "lookahead_days": lookahead if mode != "intraday" else 1,
            "trained_at": payload.get("trained_at"),
            "prediction_as_of": latest.index[-1].isoformat(),
            "data_rows": len(df),
            "training_rows": metrics.get("training_rows") or payload.get("training_rows"),
            "current_price": round(current, 2),
            "target_price": target,
            "signal": signal,
            "action": action,
            "tradeable": action != "NO_TRADE",
            "confidence": confidence,
            "p_bullish": round(p_bull * 100, 2),
            "p_bearish": round((1 - p_bull) * 100, 2),
            "xgb_p_bullish": round(xgb_p * 100, 2),
            "rf_p_bullish": round(rf_p * 100, 2) if rf_p is not None else None,
            "trend_p_bullish": round(trend_p * 100, 2) if mode == "long" and trend_p is not None else None,
            "risk_level": risk,
            "key_signal": f"Offline artifact {artifact_rec.version} | MAPE {metrics.get('mape', 'NA')} | Dir {metrics.get('direction_accuracy', 'NA')}%",
            "recommendation": f"{action} | Target Rs {target:,.2f} | SL Rs {sl:,.2f} | Risk: {risk}",
            "metrics": {
                "ensemble_accuracy": round((metrics.get("direction_accuracy") or 0) / 100, 4),
                "ensemble_auc": metrics.get("auc"),
                "ensemble_f1": metrics.get("f1"),
                "artifact_mape": metrics.get("mape"),
                "artifact_rmse": metrics.get("rmse"),
                "artifact_version": artifact_rec.version,
                "serving_mode": "offline_artifact",
            },
            "feature_importance": feat_imp,
            "macro_context": {},
            "fundamental": {},
            "oi_context": {"data_available": False},
            "model_summary": {
                "models": payload.get("models_used") or (["XGBoost", "Random Forest"] if rf_p is not None else ["XGBoost", "Trend Forecaster"]),
                "ensemble_weights": {"artifact": artifact_rec.version},
                "feature_count": len(feat_names),
                "threshold": threshold,
                "label": f"Offline artifact, lookahead={lookahead}, threshold={threshold}",
                "news_sentiment_used": False,
                "artifact_file": (artifact_rec.hyperparams or {}).get("artifact_file"),
            },
            "model_version": artifact_rec.version,
        }
        if mode == "intraday":
            base_bars = max(INTRADAY_CONFIG["TODAY"]["bars"], 1)
            horizon_scale = float(np.sqrt(max(lookahead, 1) / base_bars))
            horizon_atr = atr_abs * horizon_scale
            result.update({
                "expected_eod_price": target,
                "probability": round(max(p_bull, 1 - p_bull) * 100, 1),
                "entry_price": round(current, 2),
                "stop_loss": round(current - horizon_atr if signal == "BULLISH" else current + horizon_atr, 2),
                "target_1": round(current + direction * horizon_atr * 1.2, 2),
                "target_2": round(current + direction * horizon_atr * 2.0, 2),
                "target_3": round(current + direction * horizon_atr * 2.8, 2),
                "risk_reward": 2.0,
                "horizon_scale": round(horizon_scale, 3),
                "market_bias": "Bullish" if p_bull >= 0.55 else "Bearish" if p_bull <= 0.45 else "Neutral",
            })
        return result

    # ── Adaptive lookahead ────────────────────────────────────────────────────
    @staticmethod
    def _adapt(cfg, n_rows):
        orig=cfg["days"]; thresh=cfg["threshold"]
        cap=max(5,n_rows//3)
        eff=min(orig,cap)
        if eff<orig: thresh=thresh*(eff/orig)
        return eff,thresh

    def train_intraday(self, symbol: str, horizon_key: str = "TODAY") -> dict:
        horizon_key = horizon_key.upper().strip()
        if horizon_key not in INTRADAY_CONFIG:
            raise ValueError(f"Unknown intraday horizon: {horizon_key}. Valid: {list(INTRADAY_CONFIG.keys())}")

        cfg = INTRADAY_CONFIG[horizon_key]
        df = self._fetch_intraday(symbol, cfg["period"], cfg["interval"])
        if active_artifact is not None:
            artifact = active_artifact(symbol, horizon_key)
            if artifact:
                rec, payload = artifact
                features = build_intraday_features(df)
                return self._serve_artifact(symbol, horizon_key, rec, payload, df, features)
        lookahead = min(cfg["bars"], max(6, len(df) // 8))
        threshold = cfg["threshold"]
        logger.info(f"[ML] Intraday {symbol} | {horizon_key} | rows={len(df)} | lookahead={lookahead} bars")

        features = build_intraday_features(df)
        latest_features = features.dropna()
        combined, threshold, label_strategy = build_training_frame(features, df["Close"], lookahead, threshold, min_rows=180)
        if len(combined) < 180:
            raise ValueError(f"Only {len(combined)} clean intraday rows for {symbol}. Need more recent liquid data.")

        X_raw = combined.drop("label", axis=1).values.astype(np.float32)
        y_raw = combined["label"].values.astype(int)
        feat_names = list(combined.drop("label", axis=1).columns)
        if len(np.unique(y_raw)) < 2:
            raise ValueError(
                f"Intraday labels for {symbol}/{horizon_key} contain only one class "
                f"after adaptive labeling. Rows={len(combined)}, strategy={label_strategy}."
            )

        n_splits_cv, safe_gap = safe_splits(len(combined), lookahead)
        X_today = latest_features[feat_names].iloc[-1:].values.astype(np.float32)
        xgb_cv_p, xgb_cv_y, xgb_final = train_xgboost(X_raw, y_raw, n_splits_cv, safe_gap)
        rf_cv_p, rf_cv_y, rf_final = train_random_forest(X_raw, y_raw, n_splits_cv, safe_gap)

        xgb_p = float(xgb_final.predict_proba(X_today)[0][1])
        rf_p = float(rf_final.predict_proba(X_today)[0][1])
        p_bull = xgb_p * 0.65 + rf_p * 0.35
        ensemble_cv_p = xgb_cv_p * 0.65 + rf_cv_p * 0.35 if len(xgb_cv_p) == len(rf_cv_p) else xgb_cv_p
        ens_acc, ens_auc, ens_f1 = _metrics(xgb_cv_y, ensemble_cv_p)

        current = float(df["Close"].iloc[-1])
        atr_abs = float(_atr(df, 14).iloc[-1])
        base_bars = max(INTRADAY_CONFIG["TODAY"]["bars"], 1)
        horizon_scale = float(np.sqrt(max(lookahead, 1) / base_bars))
        horizon_atr = atr_abs * horizon_scale
        direction = 1 if p_bull >= 0.55 else -1 if p_bull <= 0.45 else 0
        signal = "BULLISH" if p_bull > 0.5 else "BEARISH"
        action = "BUY" if p_bull >= 0.58 else "SELL" if p_bull <= 0.42 else "NO_TRADE"
        confidence = round(abs(p_bull - 0.5) * 200, 1)
        probability = round(max(p_bull, 1 - p_bull) * 100, 1)
        move = direction * max(threshold, (horizon_atr / current) * 1.4) * max(confidence / 50, 0.4)
        expected_eod = round(current * (1 + move), 2)
        stop = round(current - direction * horizon_atr if direction else current - horizon_atr, 2)
        targets = [
            round(current + direction * horizon_atr * 1.2, 2),
            round(current + direction * horizon_atr * 2.0, 2),
            round(current + direction * horizon_atr * 2.8, 2),
        ] if direction else [round(current + horizon_atr * m, 2) for m in [1.0, 1.6, 2.2]]
        rr = abs(targets[1] - current) / max(abs(current - stop), 1e-6)
        risk = "HIGH" if float(features["atr_pct"].iloc[-1]) > 0.012 else "MEDIUM" if float(features["atr_pct"].iloc[-1]) > 0.006 else "LOW"

        fi = xgb_final.feature_importances_
        fi_idx = np.argsort(fi)[::-1][:12]
        feat_imp = [{"feature": feat_names[i], "importance": round(float(fi[i]), 5)} for i in fi_idx]
        rsi_now = float(_rsi(df["Close"], 14).iloc[-1])
        macd_hist = float(((_ema(df["Close"], 12) - _ema(df["Close"], 26)) - _ema((_ema(df["Close"], 12) - _ema(df["Close"], 26)), 9)).iloc[-1])
        vol_r = float(features["volume_r24"].iloc[-1]) if "volume_r24" in features else 1.0
        vwap_dist = float(features["vwap_dist"].iloc[-1])

        return {
            "symbol": symbol.upper(),
            "horizon_key": horizon_key,
            "horizon_label": cfg["label"],
            "mode": "intraday",
            "lookahead_bars": lookahead,
            "horizon_scale": round(horizon_scale, 3),
            "bar_interval": cfg["interval"],
            "trained_at": datetime.utcnow().isoformat(),
            "prediction_as_of": latest_features.index[-1].isoformat(),
            "data_rows": len(df),
            "training_rows": len(combined),
            "current_price": round(current, 2),
            "target_price": expected_eod,
            "expected_eod_price": expected_eod,
            "signal": signal,
            "action": action,
            "tradeable": action != "NO_TRADE",
            "confidence": confidence,
            "probability": probability,
            "p_bullish": round(p_bull * 100, 2),
            "p_bearish": round((1 - p_bull) * 100, 2),
            "xgb_p_bullish": round(xgb_p * 100, 2),
            "rf_p_bullish": round(rf_p * 100, 2),
            "risk_level": risk,
            "market_bias": "Bullish" if p_bull >= 0.55 else "Bearish" if p_bull <= 0.45 else "Neutral",
            "entry_price": round(current, 2),
            "stop_loss": stop,
            "target_1": targets[0],
            "target_2": targets[1],
            "target_3": targets[2],
            "risk_reward": round(rr, 2),
            "expected_holding_period": "Same trading day" if horizon_key == "TODAY" else "Next session",
            "trade_quality_score": round(min(100, probability * 0.65 + max(0, min(rr, 3)) / 3 * 35), 1),
            "metrics": {
                "ensemble_accuracy": round(ens_acc, 4),
                "ensemble_auc": round(ens_auc, 4),
                "ensemble_f1": round(ens_f1, 4),
                "cv_folds": n_splits_cv,
                "class_dist": {
                    "BULLISH": int(y_raw.sum()),
                    "BEARISH": int(len(y_raw) - y_raw.sum()),
                    "bull_pct": round(float(y_raw.mean() * 100), 1),
                },
            },
            "feature_importance": feat_imp,
            "explainability": [
                {"feature": "RSI", "stance": "Bullish" if rsi_now > 55 else "Bearish" if rsi_now < 45 else "Neutral", "impact": round(rsi_now - 50, 2), "value": round(rsi_now, 2)},
                {"feature": "MACD", "stance": "Bullish" if macd_hist > 0 else "Bearish", "impact": round(macd_hist, 4), "value": round(macd_hist, 4)},
                {"feature": "Volume", "stance": "Bullish" if vol_r > 1.2 else "Neutral", "impact": round((vol_r - 1) * 25, 2), "value": round(vol_r, 2)},
                {"feature": "VWAP", "stance": "Bullish" if vwap_dist > 0 else "Bearish", "impact": round(vwap_dist * 100, 3), "value": round(vwap_dist, 4)},
                {"feature": "Trend", "stance": "Bullish" if features["ema9_r"].iloc[-1] > 0 else "Bearish", "impact": round(float(features["ema9_r"].iloc[-1]) * 100, 3), "value": round(float(features["ema9_r"].iloc[-1]), 4)},
            ],
            "model_summary": {
                "models": ["XGBoost Intraday", "Random Forest Intraday"],
                "ensemble_weights": {"XGBoost": "65%", "Random Forest": "35%"},
                "feature_count": len(feat_names),
                "threshold": threshold,
                "label": f"BULLISH above +{threshold*100:.2f}%, BEARISH below -{threshold*100:.2f}% over {lookahead} bars",
                "label_strategy": label_strategy,
                "news_sentiment_used": False,
            },
            "recommendation": f"{action} | Entry Rs {current:,.2f} | SL Rs {stop:,.2f} | T1 Rs {targets[0]:,.2f} | T2 Rs {targets[1]:,.2f}",
        }

    # ── Full pipeline ──────────────────────────────────────────────────────────
    def train_and_predict(self, symbol: str, horizon_key: str="1M") -> dict:
        if horizon_key not in HORIZON_CONFIG:
            raise ValueError(f"Unknown horizon: {horizon_key}. Valid: {list(HORIZON_CONFIG.keys())}")

        cfg=HORIZON_CONFIG[horizon_key]; mode=cfg["mode"]
        base_yrs=10 if cfg["days"]>504 else (7 if cfg["days"]>126 else 5)
        df=self._fetch(symbol,base_yrs)
        n_raw=len(df)
        logger.info(f"[ML] {symbol} | {horizon_key} | rows={n_raw} | mode={mode}")

        lookahead,threshold=self._adapt(cfg,n_raw)
        if active_artifact is not None:
            artifact = active_artifact(symbol, horizon_key)
            if artifact:
                rec, payload = artifact
                features = build_features(df, mode=mode)
                return self._serve_artifact(symbol, horizon_key, rec, payload, df, features)

        # External signals
        macro     = get_macro_features()
        fund      = get_fundamental_features(symbol) if mode=="long" else {}
        sentiment = get_news_sentiment(symbol)

        # NSE OI / options chain features
        try:
            from ml.nse_scraper import get_oi_features
            oi_data = get_oi_features(symbol)
        except Exception as _oi_err:
            oi_data = {}
            logger.debug(f"[ML] OI features skipped: {_oi_err}")

        # Features + labels
        features=build_features(df,mode=mode,macro=macro,fund=fund,sentiment=sentiment)
        latest_features=features.dropna()
        combined, threshold, label_strategy = build_training_frame(features, df["Close"], lookahead, threshold, min_rows=50)
        if len(combined)<50:
            raise ValueError(
                f"Only {len(combined)} clean rows for {symbol}/{horizon_key}. "
                f"Stock has insufficient history ({n_raw} days).")

        X_raw =combined.drop("label",axis=1).values.astype(np.float32)
        y_raw =combined["label"].values.astype(int)
        feat_names=list(combined.drop("label",axis=1).columns)
        n_bull=int(y_raw.sum()); n_bear=int(len(y_raw)-n_bull)
        if n_bull==0 or n_bear==0:
            raise ValueError(
                f"Training labels for {symbol}/{horizon_key} contain only one class "
                f"after adaptive labeling. Rows={len(combined)}, bullish={n_bull}, bearish={n_bear}, "
                f"strategy={label_strategy}."
            )
        n_splits_cv,safe_gap=safe_splits(len(combined),lookahead)
        X_today=latest_features[feat_names].iloc[-1:].values.astype(np.float32)

        # ── Train all models ──────────────────────────────────────────────────
        logger.info(f"[ML] Training XGBoost…")
        xgb_cv_p,xgb_cv_y,xgb_final=train_xgboost(X_raw,y_raw,n_splits_cv,safe_gap)

        lstm_cv_p, lstm_cv_y, lstm_final = np.array([]), np.array([]), None
        logger.info("[ML] Training optional LSTM sequence model...")
        try:
            lstm_cv_p, lstm_cv_y, lstm_final = train_lstm_signal(X_raw, y_raw, n_splits_cv, safe_gap)
        except Exception as _lstm_err:
            logger.debug(f"[ML] LSTM skipped: {_lstm_err}")

        # Short-term: Random Forest; Long-term: Trend Forecaster
        if mode=="short":
            logger.info(f"[ML] Training Random Forest…")
            rf_cv_p,rf_cv_y,rf_final=train_random_forest(X_raw,y_raw,n_splits_cv,safe_gap)
            trend_prob_today=None
        else:
            rf_final=None; rf_cv_p=np.array([]); rf_cv_y=np.array([])
            logger.info(f"[ML] Running Trend Forecaster (Prophet-equivalent)…")
            trend_prob_today=trend_forecast_signal(df["Close"],lookahead)


        # ── Individual metrics ────────────────────────────────────────────────
        xgb_acc,xgb_auc,xgb_f1=(0.5,0.5,0.0) if len(xgb_cv_y)==0 else _metrics(xgb_cv_y,xgb_cv_p)
        rf_acc,rf_auc,rf_f1   =(0.5,0.5,0.0) if len(rf_cv_y)==0  else _metrics(rf_cv_y,rf_cv_p)
        lstm_acc,lstm_auc,lstm_f1=(0.5,0.5,0.0) if len(lstm_cv_y)==0 else _metrics(lstm_cv_y,lstm_cv_p)

        # ── Today's probabilities from each model ─────────────────────────────
        xgb_p  = float(xgb_final.predict_proba(X_today)[0][1]) if xgb_final else 0.5
        rf_p   = float(rf_final.predict_proba(X_today)[0][1])  if rf_final  else 0.5
        trend_p = trend_prob_today if trend_prob_today is not None else 0.5
        X_lstm_window = latest_features[feat_names].tail(20).values.astype(np.float32)
        lstm_p = predict_lstm_signal(lstm_final, X_lstm_window)

        # ── Weighted ensemble ─────────────────────────────────────────────────
        if mode=="short":
            fallback_p = xgb_p * SHORT_WEIGHTS["xgb"] + rf_p * SHORT_WEIGHTS["rf"]
            meta_p, meta_cv_p, meta_models = ridge_meta_stack(
                [("XGBoost", xgb_cv_p, xgb_cv_y), ("Random Forest", rf_cv_p, rf_cv_y), ("LSTM", lstm_cv_p, lstm_cv_y)],
                {"XGBoost": xgb_p, "Random Forest": rf_p, "LSTM": lstm_p},
            )
            p_bull = meta_p if meta_p is not None else fallback_p
        else:
            meta_p, meta_cv_p, meta_models = ridge_meta_stack(
                [("XGBoost", xgb_cv_p, xgb_cv_y), ("LSTM", lstm_cv_p, lstm_cv_y)],
                {"XGBoost": xgb_p, "LSTM": lstm_p},
            )
            stacked_p = meta_p if meta_p is not None else xgb_p
            p_bull=stacked_p*LONG_WEIGHTS["xgb"] + trend_p*LONG_WEIGHTS["trend"]

        # ── Meta-stacker (Ridge on CV outputs) ───────────────────────────────
        # ── Final ensemble accuracy ───────────────────────────────────────────
        if mode=="short" and len(rf_cv_p)==len(xgb_cv_p):
            fallback_cv_p=xgb_cv_p*SHORT_WEIGHTS["xgb"]+rf_cv_p*SHORT_WEIGHTS["rf"]
            ensemble_cv_p=meta_cv_p if len(meta_cv_p) else fallback_cv_p
        else:
            # The trend forecaster is a live long-horizon vote, so report XGB CV as a proxy.
            ensemble_cv_p=meta_cv_p if len(meta_cv_p) else xgb_cv_p
        ensemble_cv_y=xgb_cv_y[-len(ensemble_cv_p):] if len(ensemble_cv_p) else xgb_cv_y
        ens_acc,ens_auc,ens_f1=_metrics(ensemble_cv_y,ensemble_cv_p)
        ens_acc=round(ens_acc,4); ens_auc=round(ens_auc,4); ens_f1=round(ens_f1,4)

        # ── Signal + confidence ───────────────────────────────────────────────
        signal    ="BULLISH" if p_bull>0.5 else "BEARISH"
        confidence=round(abs(p_bull-0.5)*2*100,1)
        confidence=max(confidence,5.0)
        if p_bull>=0.62:   trade_action="STRONG_BUY"
        elif p_bull>=0.55: trade_action="BUY"
        elif p_bull<=0.38: trade_action="STRONG_SELL"
        elif p_bull<=0.45: trade_action="SELL"
        else:              trade_action="NO_TRADE"

        # ── Target price ──────────────────────────────────────────────────────
        current=float(df["Close"].iloc[-1])
        vol_ann=float(df["Close"].pct_change().std()*np.sqrt(252))
        direction=(1 if trade_action in ("BUY","STRONG_BUY")
                   else -1 if trade_action in ("SELL","STRONG_SELL")
                   else 0)
        vix=macro.get("macro_vix_last",15.0)
        vix_adj=max(0.8,min(1.3,20.0/max(vix,5)))
        raw_move=direction*threshold*(confidence/100)*(1+vol_ann*0.5)
        target=round(current*(1+raw_move*vix_adj),2)

        # ── Risk level ────────────────────────────────────────────────────────
        atr_pct=float(df["Close"].pct_change().rolling(14).std().iloc[-1]*100) or 1.0
        if vix>30 or atr_pct>3:    risk="HIGH"
        elif vix>20 or atr_pct>1.5: risk="MEDIUM"
        else:                        risk="LOW"

        # ── Feature importance (XGBoost) ──────────────────────────────────────
        fi=xgb_final.feature_importances_; fi_idx=np.argsort(fi)[::-1][:15]
        feat_imp=[{"feature":feat_names[i],"importance":round(float(fi[i]),5)} for i in fi_idx]

        # ── Global market sentiment ───────────────────────────────────────────
        sp500_ret=macro.get("macro_sp500_ret30",0.0)
        gm_sent="BULLISH" if sp500_ret>0.02 else ("BEARISH" if sp500_ret<-0.02 else "NEUTRAL")

        # ── Key signal ────────────────────────────────────────────────────────
        rsi_now=float(_rsi(df["Close"],14).iloc[-1]) if len(df)>14 else 50.0
        macd_now=float((_ema(df["Close"],12)-_ema(df["Close"],26)).iloc[-1])
        parts=[]
        if rsi_now<30:    parts.append("RSI oversold")
        elif rsi_now>70:  parts.append("RSI overbought")
        if macd_now>0:    parts.append("MACD bullish")
        else:             parts.append("MACD bearish")
        if sentiment>0.2:  parts.append("positive news")
        elif sentiment<-0.2: parts.append("negative news")
        if vix>25:         parts.append(f"VIX elevated ({vix:.0f})")
        if fund.get("fund_pe"):
            pe=fund["fund_pe"]
            if pe<15:   parts.append(f"undervalued PE={pe:.1f}")
            elif pe>40: parts.append(f"expensive PE={pe:.1f}")
        if trend_prob_today is not None:
            parts.append(f"Trend forecast: {'bullish' if trend_prob_today>0.55 else 'bearish' if trend_prob_today<0.45 else 'neutral'}")
        key_signal=" · ".join(parts[:5]) or f"{signal} ensemble"

        # ── Recommendation ────────────────────────────────────────────────────
        sl_pct={"LOW":0.05,"MEDIUM":0.07,"HIGH":0.10}.get(risk,0.07)
        sl=round(current*(1-sl_pct) if signal=="BULLISH" else current*(1+sl_pct),2)
        # ── Models used ───────────────────────────────────────────────────────
        recommendation=f"{trade_action} | Target Rs {target:,.2f} | SL Rs {sl:,.2f} | Risk: {risk}"

        models_used=["XGBoost"]
        if rf_final:  models_used.append("Random Forest")
        if lstm_final: models_used.append("LSTM")
        if meta_models: models_used.append("Ridge Meta-Stacker")
        if mode=="long": models_used.append("Trend Forecaster (STL+Fourier)")

        weights_used={}
        if mode=="short":
            weights_used={"Ridge Meta-Stacker":"XGBoost + Random Forest + LSTM"} if meta_models else {"XGBoost":"70%","Random Forest":"30%"}
        else:
            weights_used={"Ridge Stack":"65%","Trend Forecaster":"35%"}

        return {
            "symbol":        symbol.upper(),
            "horizon_key":   horizon_key,
            "horizon_label": cfg["label"],
            "mode":          mode,
            "lookahead_days":lookahead,
            "effective_lookahead": lookahead!=cfg["days"],
            "trained_at":    datetime.utcnow().isoformat(),
            "prediction_as_of": latest_features.index[-1].isoformat(),
            "data_rows":     n_raw,
            "training_rows": len(combined),
            "current_price": current,
            "target_price":  target,
            "signal":        signal,
            "action":        trade_action,
            "tradeable":     trade_action!="NO_TRADE",
            "confidence":    confidence,
            "p_bullish":     round(p_bull*100,2),
            "p_bearish":     round((1-p_bull)*100,2),
            "xgb_p_bullish": round(xgb_p*100,2),
            "rf_p_bullish":  round(rf_p*100,2) if rf_final else None,
            "lstm_p_bullish":round(lstm_p*100,2) if lstm_p is not None else None,
            "trend_p_bullish":round(trend_p*100,2) if mode=="long" else None,
            "risk_level":    risk,
            "news_sentiment_score": round(sentiment,3),
            "global_market_sentiment": gm_sent,
            "key_signal":    key_signal,
            "recommendation":recommendation,
            "metrics": {
                "ensemble_accuracy": ens_acc,
                "ensemble_auc":      ens_auc,
                "ensemble_f1":       ens_f1,
                "ensemble_cv_scope": "weighted_vote" if mode=="short" else "xgb_proxy",
                "xgb_accuracy":  round(xgb_acc,4), "xgb_auc":  round(xgb_auc,4), "xgb_f1":  round(xgb_f1,4),
                "rf_accuracy":   round(rf_acc,4)  if rf_final  else None,
                "rf_auc":        round(rf_auc,4)  if rf_final  else None,
                "rf_f1":         round(rf_f1,4)   if rf_final  else None,
                "lstm_accuracy": round(lstm_acc,4) if lstm_final else None,
                "lstm_auc":      round(lstm_auc,4) if lstm_final else None,
                "lstm_f1":       round(lstm_f1,4) if lstm_final else None,
                "cv_folds":      n_splits_cv,
                "rf_trained":    rf_final is not None,
                "lstm_trained":  lstm_final is not None,
                "ridge_stacker":  meta_models,
                "trend_trained": mode=="long",
                "class_dist": {"BULLISH":n_bull,"BEARISH":n_bear,
                               "bull_pct":round(n_bull/max(len(y_raw),1)*100,1)},
                "label_strategy": label_strategy,
            },
            "feature_importance": feat_imp,
            "macro_context": {
                "vix":       round(vix,2),
                "sp500_30d": round(macro.get("macro_sp500_ret30",0)*100,2),
                "gold_30d":  round(macro.get("macro_gold_ret30",0)*100,2),
                "usdinr":    round(macro.get("macro_usdinr_last",83.0),2),
                "crude_30d": round(macro.get("macro_crude_ret30",0)*100,2),
                "nasdaq_30d":round(macro.get("macro_nasdaq_ret30",0)*100,2),
                "nikkei_30d":round(macro.get("macro_nikkei_ret30",0)*100,2),
            },
            "fundamental": {k.replace("fund_",""):round(v,4) for k,v in fund.items()} if fund else {},
            "oi_context": {
                "pcr":           oi_data.get("pcr"),
                "pcr_signal":    oi_data.get("pcr_signal"),
                "max_pain":      oi_data.get("max_pain"),
                "max_pain_dist": oi_data.get("max_pain_dist_pct"),
                "iv_percentile": oi_data.get("iv_percentile"),
                "oi_signal":     oi_data.get("oi_signal"),
                "oi_buildup":    oi_data.get("oi_buildup"),
                "data_available":oi_data.get("data_available", False),
            } if oi_data else {"data_available": False},
            "model_summary": {
                "models":              models_used,
                "ensemble_weights":    weights_used,
                "feature_count":       len(feat_names),
                "threshold":           threshold,
                "label":               f"BULLISH above +{threshold*100:.0f}%, BEARISH below -{threshold*100:.0f}% when strict labels are usable",
                "label_strategy":      label_strategy,
                "macro_features":      len(macro),
                "fundamental_features":len(fund),
                "news_sentiment_used": False,
            },
        }
