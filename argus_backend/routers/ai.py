"""
/api/ai — Technical signals + Unified Smart ML Prediction
Supports: All NSE/BSE stocks + Indices (NIFTY50, SENSEX, BANKNIFTY)
"""
from fastapi import APIRouter, HTTPException, Query
from datetime import datetime
import yfinance as yf
import pandas as pd
import numpy as np
import threading
import logging
import re

from core.config import settings
from core.cache import cache_get, cache_set

logger = logging.getLogger("argus.ai")
router = APIRouter()

_ml_engine = None
_ml_lock   = threading.Lock()

def get_ml_engine():
    global _ml_engine
    if _ml_engine is None:
        with _ml_lock:
            if _ml_engine is None:
                try:
                    from ml.engine import ARGUSMLEngine
                    _ml_engine = ARGUSMLEngine()
                    logger.info("[ML] Engine ready")
                except ImportError as e:
                    logger.warning(f"[ML] Unavailable: {e}")
                    _ml_engine = "unavailable"
    return None if _ml_engine == "unavailable" else _ml_engine

def nse_sym(symbol: str) -> str:
    s = symbol.upper().strip()
    if s in ("^NSEI","^BSESN","^NSEBANK","^NSMIDCP"): return s
    if s in ("NIFTY50","NIFTY","NSEI"):   return "^NSEI"
    if s in ("SENSEX","BSESN"):           return "^BSESN"
    if s in ("BANKNIFTY","NSEBANK"):      return "^NSEBANK"
    if s.startswith("^") or s.endswith((".NS",".BO")): return s
    return f"{s}{settings.NSE_SUFFIX}"

def get_df(symbol: str, period: str = "6mo") -> pd.DataFrame:
    yfm = nse_sym(symbol)
    ck  = f"df:{yfm}:{period}"
    c   = cache_get(ck)
    if c is not None: return c
    try:
        df = yf.Ticker(yfm).history(period=period, interval="1d")
        if not df.empty: cache_set(ck, df, ttl=300)
        return df
    except: return pd.DataFrame()

def rsi(s, p=14):
    d=s.diff(); g=d.clip(lower=0).rolling(p).mean(); l=(-d.clip(upper=0)).rolling(p).mean()
    return 100-(100/(1+g/l.replace(0,np.nan)))

def macd(s):
    ml=s.ewm(span=12,adjust=False).mean()-s.ewm(span=26,adjust=False).mean()
    ms=ml.ewm(span=9,adjust=False).mean()
    return float(ml.iloc[-1]),float(ms.iloc[-1]),float((ml-ms).iloc[-1])

def bollinger(s):
    sm=s.rolling(20).mean(); st=s.rolling(20).std()
    up=sm+2*st; lo=sm-2*st; p=s.iloc[-1]
    pb=(p-lo.iloc[-1])/(up.iloc[-1]-lo.iloc[-1]) if (up.iloc[-1]-lo.iloc[-1])!=0 else 0.5
    return round(float(pb),4),round(float(up.iloc[-1]),2),round(float(sm.iloc[-1]),2),round(float(lo.iloc[-1]),2)

def ema_cross(s):
    e20=s.ewm(span=20,adjust=False).mean().iloc[-1]
    e50=s.ewm(span=50,adjust=False).mean().iloc[-1]
    return round(float(e20),2),round(float(e50),2)

def adx(df,p=14):
    h,l,c=df["High"],df["Low"],df["Close"]
    pdm=h.diff().clip(lower=0); ndm=(-l.diff()).clip(lower=0)
    tr=pd.concat([h-l,(h-c.shift()).abs(),(l-c.shift()).abs()],axis=1).max(axis=1)
    atr=tr.rolling(p).mean()
    pdi=100*(pdm.rolling(p).mean()/atr.replace(0,np.nan))
    ndi=100*(ndm.rolling(p).mean()/atr.replace(0,np.nan))
    dx=100*(pdi-ndi).abs()/(pdi+ndi).replace(0,np.nan)
    v=dx.rolling(p).mean().iloc[-1]
    return round(float(v),2) if not np.isnan(v) else 20.0

def stoch(df,p=14):
    lo=df["Low"].rolling(p).min(); hi=df["High"].rolling(p).max()
    k=100*(df["Close"]-lo)/(hi-lo).replace(0,np.nan)
    v=k.iloc[-1]; return round(float(v),2) if not np.isnan(v) else 50.0

def obv_dir(df):
    o=(np.sign(df["Close"].diff())*df["Volume"]).fillna(0).cumsum()
    return "Rising" if o.iloc[-1]>o.iloc[-5] else "Falling"

def pivot(df):
    prev=df.iloc[-2]; p=(prev["High"]+prev["Low"]+prev["Close"])/3
    r1=2*p-prev["Low"]; r2=p+(prev["High"]-prev["Low"])
    s1=2*p-prev["High"]; s2=p-(prev["High"]-prev["Low"])
    return round(p,2),round(r1,2),round(r2,2),round(s1,2),round(s2,2)

# ─────────────────────────────────────────────────────────────────────────────
@router.get("/signals/{symbol}")
async def get_signals(symbol: str):
    ck = f"signals:{symbol.upper()}"
    c  = cache_get(ck)
    if c: return c

    df = get_df(symbol, "6mo")
    if df.empty or len(df)<30:
        raise HTTPException(404, f"Insufficient data for {symbol}")

    cl=df["Close"]; price=float(cl.iloc[-1])
    r=round(float(rsi(cl).iloc[-1]),2)
    mv,ms,mh=macd(cl)
    pb,bbu,bbm,bbl=bollinger(cl)
    e20,e50=ema_cross(cl)
    adxv=adx(df); sk=stoch(df); ot=obv_dir(df)
    pv,r1,r2,s1,s2=pivot(df)

    rsi_sig="SELL" if r>=70 else ("BUY" if r<=30 else ("BUY" if r>50 else "NEUTRAL"))
    macd_sig="BUY" if mh>0 else "SELL"
    bb_sig="SELL" if pb>0.8 else ("BUY" if pb<0.2 else "NEUTRAL")
    ema_sig="BUY" if (e20>e50 and price>e20) else ("SELL" if e20<e50 else "NEUTRAL")
    stoch_sig="SELL" if sk>=80 else ("BUY" if sk<=20 else "NEUTRAL")
    adx_sig="BUY" if adxv>=25 else "NEUTRAL"
    obv_sig="BUY" if ot=="Rising" else "SELL"
    piv_sig="BUY" if price>pv else "SELL"

    signals=[
        {"indicator":"RSI (14)",       "value":r,        "signal":rsi_sig,  "strength":min(int(abs(r-50)*2+40),95)},
        {"indicator":"MACD",           "value":f"{mh:+.3f}", "signal":macd_sig,"strength":min(int(abs(mh)*500+55),95)},
        {"indicator":"Bollinger Bands","value":round(pb,2),"signal":bb_sig, "strength":int(abs(pb-0.5)*120+40)},
        {"indicator":"EMA 20/50",      "value":f"{e20:.0f}/{e50:.0f}","signal":ema_sig,"strength":70},
        {"indicator":"Stochastic",     "value":sk,       "signal":stoch_sig,"strength":min(int(abs(sk-50)+50),90)},
        {"indicator":"ADX",            "value":adxv,     "signal":adx_sig, "strength":min(int(adxv*2),90)},
        {"indicator":"OBV",            "value":ot,       "signal":obv_sig, "strength":65},
        {"indicator":"Pivot Point",    "value":pv,       "signal":piv_sig, "strength":60},
        {"indicator":"Support 1",      "value":s1,       "signal":"BUY",   "strength":60},
        {"indicator":"Support 2",      "value":s2,       "signal":"BUY",   "strength":55},
        {"indicator":"Resistance 1",   "value":r1,       "signal":"SELL",  "strength":60},
        {"indicator":"Resistance 2",   "value":r2,       "signal":"SELL",  "strength":55},
    ]
    result={"symbol":symbol.upper(),"price":round(price,2),"rsi":r,
            "ema20":e20,"ema50":e50,"pivot":pv,"r1":r1,"r2":r2,"s1":s1,"s2":s2,
            "signals":signals,"generated_at":datetime.utcnow().isoformat()}
    cache_set(ck,result,ttl=300)
    return result

@router.get("/predict/{symbol}")
async def predict(symbol: str, horizon: str = Query("7D")):
    ck=f"predict:{symbol.upper()}:{horizon}"; c=cache_get(ck)
    if c: return c
    df=get_df(symbol,"6mo")
    if df.empty or len(df)<30:
        raise HTTPException(404,f"Insufficient data for {symbol}")
    cl=df["Close"]; price=float(cl.iloc[-1])
    r=float(rsi(cl).iloc[-1]); _,_,mh=macd(cl); pb,_,_,_=bollinger(cl)
    e20,e50=ema_cross(cl); adxv=adx(df); ot=obv_dir(df)
    score=0.0; reasons=[]
    if r<30:     score+=25; reasons.append({"factor":"RSI Oversold","impact":"POSITIVE","weight":0.25,"description":f"RSI={r:.1f}"})
    elif r>70:   score-=25; reasons.append({"factor":"RSI Overbought","impact":"NEGATIVE","weight":-0.25,"description":f"RSI={r:.1f}"})
    elif r>50:   score+=12; reasons.append({"factor":"RSI Momentum","impact":"POSITIVE","weight":0.12,"description":f"RSI={r:.1f}"})
    else:        score-=10; reasons.append({"factor":"RSI Momentum","impact":"NEGATIVE","weight":-0.10,"description":f"RSI={r:.1f}"})
    if mh>0:     score+=20; reasons.append({"factor":"MACD","impact":"POSITIVE","weight":0.20,"description":f"hist={mh:+.3f}"})
    else:        score-=20; reasons.append({"factor":"MACD","impact":"NEGATIVE","weight":-0.20,"description":f"hist={mh:+.3f}"})
    if e20>e50:  score+=20; reasons.append({"factor":"EMA","impact":"POSITIVE","weight":0.20,"description":"Golden cross"})
    else:        score-=15; reasons.append({"factor":"EMA","impact":"NEGATIVE","weight":-0.15,"description":"Death cross"})
    if adxv>25:
        d=15 if score>0 else -15; score+=d
        reasons.append({"factor":"ADX","impact":"POSITIVE" if d>0 else "NEGATIVE","weight":0.15,"description":f"ADX={adxv:.1f}"})
    if ot=="Rising": score+=10; reasons.append({"factor":"OBV","impact":"POSITIVE","weight":0.10,"description":"Rising OBV"})
    else:        score-=10; reasons.append({"factor":"OBV","impact":"NEGATIVE","weight":-0.10,"description":"Falling OBV"})
    score=max(-100,min(100,score))
    buy_c=sum(1 for r2 in reasons if r2["impact"]=="POSITIVE")
    sell_c=len(reasons)-buy_c
    conf=round(50+max(buy_c,sell_c)/max(len(reasons),1)*40+(abs(score)/100)*10,1)
    trend=("STRONG_BUY" if score>=30 else "BUY" if score>=10 else
           "STRONG_SELL" if score<=-30 else "SELL" if score<=-10 else "NEUTRAL")
    hdays={"1D":1,"7D":7,"30D":30,"90D":90}.get(horizon,7)
    vol=float(cl.pct_change().std()*100)
    tp=round(price*(1+(score/100)*vol*(hdays**0.5)*0.5/100),2)
    result={"symbol":symbol.upper(),"horizon":horizon,"current_price":round(price,2),
            "target_price":tp,"confidence":min(conf,92),"trend":trend,"score":round(score,1),
            "reasoning":reasons,"generated_at":datetime.utcnow().isoformat(),"model_type":"rule_based"}
    cache_set(ck,result,ttl=300)
    return result

@router.get("/sentiment")
async def get_sentiment():
    ck="market_sentiment"; c=cache_get(ck)
    if c: return c
    try:
        df=yf.Ticker("^NSEI").history(period="30d",interval="1d")
        if df.empty: raise Exception("No data")
        cl=df["Close"]; ret=cl.pct_change().dropna()
        mom=float(ret.mean()*100); vol=float(ret.std()*100)
        ms=min(max(50+mom*20,0),100); vs=max(0,min(100-vol*10,100))
        ma5=cl.rolling(5).mean().iloc[-1]; ma20=cl.rolling(20).mean().iloc[-1]
        ts=70 if ma5>ma20 else 35
        overall=round(ms*0.4+vs*0.3+ts*0.3,1); overall=min(max(overall,5),95)
        label=("Extreme Greed" if overall>=75 else "Greed" if overall>=55 else
               "Neutral" if overall>=45 else "Fear" if overall>=25 else "Extreme Fear")
        result={"overall":overall,"label":label,
                "news":round(min(max(overall+8,10),95),1),
                "social":round(min(max(overall-5,10),90),1),
                "options":round(min(max(vs,10),90),1),
                "momentum":round(min(max(ms,10),90),1)}
        cache_set(ck,result,ttl=300); return result
    except:
        return {"overall":50,"label":"Neutral","news":50,"social":50,"options":50,"momentum":50}

@router.get("/oi/{symbol}")
async def get_options_context(symbol: str):
    from ml.nse_scraper import get_oi_features
    return get_oi_features(symbol)

@router.get("/insights")
async def get_insights():
    sentiment = await get_sentiment()
    score = sentiment.get("overall", 50)
    label = sentiment.get("label", "Neutral")
    priority = "HIGH" if score >= 75 or score <= 25 else "MEDIUM"
    return [
        {
            "id": "market-sentiment",
            "type": "OPPORTUNITY" if score >= 55 else "RISK" if score < 45 else "ALERT",
            "title": f"Market sentiment: {label}",
            "body": f"NIFTY momentum, volatility, and trend factors produce a composite score of {score:.1f}/100.",
            "confidence": round(abs(score - 50) * 2, 1),
            "createdAt": datetime.utcnow().isoformat(),
            "priority": priority,
        },
        {
            "id": "risk-discipline",
            "type": "ALERT",
            "title": "Use confirmation before entering a trade",
            "body": "Review technical signals, live news context, and the horizon model together. Low-edge model outputs are marked NO_TRADE.",
            "confidence": 90,
            "createdAt": datetime.utcnow().isoformat(),
            "priority": "MEDIUM",
        },
    ]

@router.post("/chat")
async def chat(payload: dict):
    message = str(payload.get("message", "")).strip()
    msg = message.lower()
    if not message:
        raise HTTPException(400, "Message is required")

    explanations = {
        "rsi": "**RSI** measures momentum from 0 to 100. Above 70 is commonly treated as overbought, below 30 as oversold. Confirm it with trend, volume, and support levels.",
        "macd": "**MACD** compares fast and slow moving averages. A positive histogram supports bullish momentum; a negative histogram supports bearish momentum. It works best with price structure and volume.",
        "candlestick": "**Candlesticks** show open, high, low, and close for each period. Green candles close above their open; red candles close below. Use patterns only with trend and volume confirmation.",
        "support": "**Support and resistance** are price zones where demand or supply previously appeared. A breakout is stronger when volume expands and price holds beyond the level.",
    }
    for keyword, reply in explanations.items():
        if keyword in msg or (keyword == "support" and "resistance" in msg):
            return {"reply": reply, "source": "market_education"}

    ignored = {"ARGUS","AI","NSE","BSE","RSI","MACD","EMA","ADX","OBV","BUY","SELL","TODAY"}
    candidates = [token for token in re.findall(r"\b[A-Z][A-Z0-9.-]{1,20}\b", message) if token not in ignored]
    if candidates:
        symbol = candidates[-1]
        try:
            from routers.market import get_quote
            quote = await get_quote(symbol)
            signal_data = await get_signals(symbol)
            signals = signal_data.get("signals", [])
            buys = sum(1 for item in signals if item.get("signal") == "BUY")
            sells = sum(1 for item in signals if item.get("signal") == "SELL")
            stance = "BUY bias" if buys > sells else "SELL bias" if sells > buys else "NEUTRAL"
            reply = (
                f"**{quote.symbol} - {quote.name}**\n\n"
                f"- Price: Rs {quote.price:,.2f} ({quote.change_percent:+.2f}% today)\n"
                f"- Technical stance: {stance} ({buys} buy / {sells} sell signals)\n"
                f"- RSI: {signal_data.get('rsi', 0):.1f}\n"
                f"- Pivot: Rs {signal_data.get('pivot', 0):,.2f}\n"
                f"- Support: Rs {signal_data.get('s1', 0):,.2f}\n"
                f"- Resistance: Rs {signal_data.get('r1', 0):,.2f}\n\n"
                "Use the AI Predictions page for the trained horizon model. This is market context, not financial advice."
            )
            return {"reply": reply, "source": "live_market_context", "symbol": quote.symbol}
        except Exception:
            return {"reply": f"I could not load live data for **{symbol}**. Try an exact NSE symbol such as RELIANCE or a BSE symbol ending in `.BO`.", "source": "symbol_error"}

    return {
        "reply": "I can explain indicators or load live context for a stock. Ask `Analyse RELIANCE`, `Explain RSI`, or `What are support and resistance levels?`",
        "source": "assistant_help",
    }

@router.get("/ml/status")
async def ml_status():
    try:
        import sklearn, xgboost
        try:
            import tensorflow as tensorflow_pkg
            tensorflow_version = tensorflow_pkg.__version__
        except ImportError:
            tensorflow_version = None
        return {"available":True,
                "sklearn":sklearn.__version__,"xgboost":xgboost.__version__,
                "tensorflow": tensorflow_version,
                "lstm_available": tensorflow_version is not None,
                "horizons":{"short_term":["1W","1M","3M","6M"],"long_term":["1Y","2Y","3Y","5Y"]}}
    except ImportError as e:
        return {"available":False,"error":str(e),
                "install_cmd":"pip install scikit-learn xgboost --break-system-packages"}

@router.get("/smart-predict/{symbol}")
async def smart_predict(
    symbol: str,
    horizon: str = Query("1M", description="1W|1M|3M|6M|1Y|2Y|3Y"),
    force_retrain: bool = Query(False),
):
    sym = symbol.upper().strip()
    ck  = f"smart_predict:{sym}:{horizon}"
    if not force_retrain:
        c = cache_get(ck)
        if c:
            c["from_cache"] = True
            return c
    engine = get_ml_engine()
    if engine is None:
        raise HTTPException(503, detail={
            "error":"ML engine unavailable.",
            "install_cmd":"pip install scikit-learn xgboost --break-system-packages"})
    try:
        result = engine.train_and_predict(sym, horizon_key=horizon)
    except ValueError as e:
        raise HTTPException(422, detail=str(e))
    except Exception as e:
        logger.error(f"[ML] {sym}/{horizon}: {e}", exc_info=True)
        raise HTTPException(500, detail=f"ML error: {str(e)}")
    result["from_cache"] = False
    cache_set(ck, result, ttl=21600)

    # Save prediction to DB for tracking + verification
    try:
        from services.prediction_tracker import save_prediction
        from core.database import SessionLocal, OISnapshot
        # Gather indicator snapshot
        indicators = {}
        sig_data = cache_get(f"signals:{sym}")
        if sig_data:
            indicators = {
                "rsi":   sig_data.get("rsi"),
                "ema20": sig_data.get("ema20"),
                "ema50": sig_data.get("ema50"),
                "pivot": sig_data.get("pivot"),
                "r1":    sig_data.get("r1"),
                "s1":    sig_data.get("s1"),
            }
        oi_data = result.get("oi_context", {})
        save_prediction(result, indicators=indicators, oi_data=oi_data)
    except Exception as _se:
        logger.debug(f"[AI] save_prediction error: {_se}")

    return result


@router.get("/ml/predict/{symbol}")
async def legacy_ml_predict(
    symbol: str,
    force_retrain: bool = Query(False),
):
    """
    Compatibility adapter for the older /ml-predictions frontend page.
    The canonical prediction route is /api/ai/smart-predict/{symbol}.
    """
    result = await smart_predict(symbol, horizon="1M", force_retrain=force_retrain)
    p_bull = float(result.get("p_bullish") or 50)
    p_bear = float(result.get("p_bearish") or 50)
    action = str(result.get("action") or "NO_TRADE")
    signal = (
        "BUY" if action in {"BUY", "STRONG_BUY"} else
        "SELL" if action in {"SELL", "STRONG_SELL"} else
        "HOLD"
    )
    metrics = result.get("metrics") or {}
    feature_importance = result.get("feature_importance") or []
    return {
        "symbol": result.get("symbol", symbol.upper()),
        "trained_at": result.get("trained_at"),
        "data_rows": result.get("data_rows", 0),
        "training_rows": result.get("training_rows", 0),
        "class_distribution": metrics.get("class_dist", {}),
        "lookahead_days": result.get("lookahead_days", 20),
        "latest_signal": signal,
        "confidence": result.get("confidence", 0),
        "proba": {
            "HOLD": max(0, 100 - max(p_bull, p_bear)),
            "BUY": p_bull if signal == "BUY" else 0,
            "SELL": p_bear if signal == "SELL" else 0,
            "SHORT": 0,
        },
        "metrics": {
            "accuracy": metrics.get("ensemble_accuracy", 0),
            "precision_macro": metrics.get("ensemble_accuracy", 0),
            "recall_macro": metrics.get("ensemble_accuracy", 0),
            "f1_macro": metrics.get("ensemble_f1", 0),
            "f1_weighted": metrics.get("ensemble_f1", 0),
            "roc_auc_macro": metrics.get("ensemble_auc"),
            "confusion_matrix": [[0, 0, 0, 0] for _ in range(4)],
            "per_class": {},
            "model_comparison": {
                "XGBoost": metrics.get("xgb_f1", 0) or 0,
                "Random Forest": metrics.get("rf_f1", 0) or 0,
                "LSTM": metrics.get("lstm_f1", 0) or 0,
                "Ensemble": metrics.get("ensemble_f1", 0) or 0,
            },
            "cv_folds": metrics.get("cv_folds", 0),
            "cv_strategy": "walk-forward",
        },
        "feature_importance": feature_importance,
        "model_summary": {
            "models_used": result.get("model_summary", {}).get("models", []),
            "ensemble_weights": result.get("model_summary", {}).get("ensemble_weights", {}),
            "feature_count": result.get("model_summary", {}).get("feature_count", 0),
            "label_encoding": {"0": "BEARISH", "1": "BULLISH"},
            "signal_thresholds": {
                "BUY": "Action is BUY or STRONG_BUY",
                "SELL": "Action is SELL or STRONG_SELL",
                "HOLD": "Action is NO_TRADE",
                "SHORT": "Reserved",
            },
        },
    }


@router.get("/intraday-predict/{symbol}")
async def intraday_predict(
    symbol: str,
    horizon: str = Query("TODAY", description="TODAY|TOMORROW"),
    force_retrain: bool = Query(False),
):
    sym = symbol.upper().strip()
    horizon = horizon.upper().strip()
    ck = f"intraday_predict:{sym}:{horizon}"
    if not force_retrain:
        c = cache_get(ck)
        if c:
            c["from_cache"] = True
            return c
    engine = get_ml_engine()
    if engine is None:
        raise HTTPException(503, detail={
            "error": "ML engine unavailable.",
            "install_cmd": "pip install scikit-learn xgboost --break-system-packages",
        })
    try:
        result = engine.train_intraday(sym, horizon_key=horizon)
    except ValueError as e:
        raise HTTPException(422, detail=str(e))
    except Exception as e:
        logger.error(f"[ML] intraday {sym}/{horizon}: {e}", exc_info=True)
        raise HTTPException(500, detail=f"Intraday ML error: {str(e)}")
    result["from_cache"] = False
    cache_set(ck, result, ttl=900)

    try:
        from services.prediction_tracker import save_prediction
        tracker_result = {
            **result,
            "horizon_label": result.get("horizon_label", horizon),
            "lookahead_days": 1 if horizon == "TODAY" else 2,
            "mode": "intraday",
        }
        save_prediction(tracker_result, indicators={"intraday_explainability": result.get("explainability", [])}, oi_data={})
    except Exception as _se:
        logger.debug(f"[AI] save intraday prediction error: {_se}")

    return result

# ─────────────────────────────────────────────────────────────────────────────
# News endpoints
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/news/{symbol}")
async def get_stock_news(symbol: str, limit: int = 10):
    """News + sentiment for a specific stock."""
    try:
        from services.news_service import get_sentiment_for_symbol, get_recent_news
        sentiment = get_sentiment_for_symbol(symbol)
        articles  = get_recent_news(symbol=symbol, limit=limit)
        return {
            "symbol":    symbol.upper(),
            "sentiment": sentiment,
            "articles":  articles,
        }
    except Exception as e:
        # Fallback: use yfinance news directly
        import yfinance as yf
        from services.news_service import score_sentiment, _categorise
        try:
            sym = symbol.upper()
            if not sym.startswith("^") and not sym.endswith((".NS",".BO")):
                sym += ".NS"
            news = yf.Ticker(sym).news or []
            articles = []
            for item in news[:limit]:
                title = item.get("title","")
                if not title: continue
                score, label, bull, bear = score_sentiment(title)
                from datetime import datetime
                pub_ts = item.get("providerPublishTime")
                pub_dt = datetime.fromtimestamp(pub_ts).isoformat() if pub_ts else datetime.utcnow().isoformat()
                articles.append({
                    "headline":       title,
                    "source":         item.get("publisher","NSE"),
                    "url":            item.get("link",""),
                    "published_at":   pub_dt,
                    "sentiment_score":score,
                    "sentiment_label":label,
                    "category":       _categorise(title),
                })
            scores = [a["sentiment_score"] for a in articles]
            avg    = sum(scores)/len(scores) if scores else 0.0
            return {
                "symbol":   symbol.upper(),
                "sentiment":{"score":round(avg,3),"label":"POSITIVE" if avg>0.1 else "NEGATIVE" if avg<-0.1 else "NEUTRAL","article_count":len(articles)},
                "articles": articles,
            }
        except Exception as e2:
            return {"symbol":symbol.upper(),"sentiment":{"score":0.0,"label":"NEUTRAL","article_count":0},"articles":[]}


@router.get("/news")
async def get_market_news(limit: int = 20):
    """General market news (no specific stock)."""
    try:
        from services.news_service import get_recent_news, refresh_market_news
        articles = get_recent_news(symbol=None, limit=limit)
        if not articles:
            refresh_market_news()
            articles = get_recent_news(symbol=None, limit=limit)
        return {"articles": articles, "count": len(articles)}
    except Exception as e:
        return {"articles": [], "count": 0, "error": str(e)}
