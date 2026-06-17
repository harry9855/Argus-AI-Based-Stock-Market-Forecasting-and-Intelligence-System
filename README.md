<div align="center">

# 🔭 ARGUS
### AI-Powered Financial Intelligence Platform for Indian Markets

[![Python](https://img.shields.io/badge/Python-3.10+-3776AB?style=flat&logo=python&logoColor=white)](https://python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.100+-009688?style=flat&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![Next.js](https://img.shields.io/badge/Next.js-14-000000?style=flat&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-3178C6?style=flat&logo=typescript&logoColor=white)](https://typescriptlang.org)
[![License](https://img.shields.io/badge/License-MIT-green?style=flat)](LICENSE)

**A full-stack research terminal combining live NSE/BSE market data, a 6-model ML ensemble, RAG-powered AI chatbot, portfolio tracking, paper trading, and wealth planning — all in one platform.**

[Features](#-features) · [Architecture](#-architecture) · [ML Engine](#-ml-engine) · [Quick Start](#-quick-start) · [API Reference](#-api-reference) · [Screenshots](#-screenshots)

</div>    

---

## 📌 Overview

ARGUS answers a single question:

> *"Can one application help a user observe the market, analyze a stock, manage money, test trades, receive alerts, and ask an AI assistant for context?"*

It is built as a research terminal — not a broker or execution platform. Every prediction comes with a confidence score, risk level, stop loss, and targets so users can reason about the output rather than blindly follow it.

**Key numbers at a glance:**

| Metric | Value |
|--------|-------|
| ML Models in Ensemble | 6 |
| Directional Accuracy | 75 – 85% |
| REST API Endpoints | 40+ |
| Prediction Horizons | 9 (TODAY → 5Y) |
| Tracked Prediction Signals | 100+ |
| Scheduled Background Jobs | 4 |
| Database Tables | 20+ |

---

## ✨ Features

### 📊 Market Dashboard
- Live index quotes — NIFTY, SENSEX, BANKNIFTY
- Watchlist with real-time WebSocket price ticks
- Top gainers / losers, sector heatmap, global markets grid
- Market sentiment scoring from momentum, volatility, and trend

### 🤖 AI Predictions
Three prediction workflows, each with entry, stop loss, targets, risk/reward, and quality score:

| Mode | Horizons | Models Used |
|------|----------|-------------|
| **Intraday** | TODAY, TOMORROW | XGBoost + Random Forest |
| **Swing** | 1W, 1M, 3M, 6M | XGBoost + RF + optional LSTM + Ridge Stack |
| **Investment** | 1Y, 2Y, 3Y, 5Y | XGBoost + LSTM + Trend Forecaster + Ridge Stack |

### 📈 Technical Analysis
- RSI, MACD, Bollinger Bands, EMA, Stochastic, ADX, OBV, Pivot levels
- Signal confluence view — multiple indicators interpreted together
- Support and resistance zone detection

### 🏢 Fundamental Analysis
- Market cap, PE, EPS, book value, dividend yield
- Valuation and quality scores
- Balance sheet style data via yfinance

### 🧠 AI Chatbot (RAG + Ollama)
- Intent detection and symbol extraction from natural language
- Builds live ARGUS context: quotes, signals, portfolio, predictions
- Retrieves relevant documents from ChromaDB vector store
- Calls Ollama (Qwen 2.5 3B) locally — no paid API required
- Falls back to deterministic summaries when Ollama is offline
- Validates responses to reduce hallucination

### 📡 Model Monitor
- Every prediction saved with symbol, horizon, price, confidence, and probabilities
- APScheduler evaluates expired predictions automatically
- Accuracy, AUC, F1, MAPE, direction accuracy tracked per model
- Feedback engine classifies failure root causes (volatility regime, RSI misleading, sentiment conflict, etc.)
- Guarded offline retraining — candidate model only replaces active model if metrics improve

### 🔔 Alerts
- Price above / below, RSI overbought / oversold, volume surge, breakout, AI signal
- Scheduler checks every 60 seconds
- Toggle, delete, and view triggered alerts

### 💼 Portfolio & Paper Trading
- Track holdings with quantity, average cost, current value, unrealized P&L
- CSV import from broker formats with auto column detection
- Paper trading with virtual cash — buy/sell without real money
- Allocation charts by symbol and sector

### 💰 Wealth Management
- Income, expenses, assets, liabilities, insurance, goals, SIPs, investments
- Net worth = assets − liabilities
- Monthly surplus = income − expenses
- AI allocation recommendations based on user profile

---

## 🏗 Architecture

```
Browser
  │
  ▼
Next.js 14 Frontend (TypeScript + TailwindCSS + Zustand)
  │
  ▼
lib/api/index.ts  ──  API service layer
  │
  ▼
FastAPI Backend (Python)
  │
  ├── routers/market.py       ← quotes, OHLCV, indices, search
  ├── routers/ai.py           ← signals, sentiment, ML predictions
  ├── routers/monitoring.py   ← model monitor, evaluations, retraining
  ├── routers/chat.py         ← chatbot, RAG, Ollama
  ├── routers/portfolio.py    ← portfolio, paper trading
  ├── routers/alerts.py       ← alert CRUD + scheduler checks
  ├── routers/wealth.py       ← wealth planning + allocation
  ├── routers/fundamental.py  ← fundamentals via yfinance
  └── routers/websocket.py    ← live WebSocket tick stream
  │
  ├── ml/engine.py            ← online feature engineering + prediction
  ├── ml/offline_retrainer.py ← guarded artifact retraining
  ├── ml/artifact_store.py    ← model save / load / registry
  ├── ml/nse_scraper.py       ← NSE options chain (PCR, max pain, OI)
  │
  ├── services/prediction_tracker.py  ← save + evaluate predictions
  ├── services/feedback_engine.py     ← failure analysis + retrain decisions
  └── services/news_service.py        ← news fetch + sentiment scoring
  │
  ├── SQLite (via SQLAlchemy)   ← persistent application state
  ├── ChromaDB                  ← vector store for RAG
  ├── Ollama (Qwen 2.5 3B)      ← local LLM
  └── yfinance + NSE scraper    ← market data
```

### Request Lifecycle

```
User action in React
  → Frontend API wrapper (fetch)
  → FastAPI route (validate input)
  → Service / ML engine
  → Database / External API
  → JSON response
  → React state update → UI re-render
```

---

## 🧪 ML Engine

### Feature Engineering

The engine builds 60+ features from raw OHLCV data:

| Category | Features |
|----------|----------|
| Returns | `ret_1d` → `ret_20d`, `logret_1d` → `logret_20d` |
| Volatility | `vol_5d`, `vol_10d`, `vol_20d`, rolling range |
| Momentum | RSI (7/14/21), MACD, MACD histogram, MACD cross |
| Trend | EMA (9/21/50/200), golden cross, Supertrend |
| Bands | Bollinger `pct_b`, `bb_width`, `bb_squeeze` |
| Volume | OBV, CMF (Chaikin Money Flow), volume surge |
| Structure | Candlestick patterns (doji, hammer, engulfing), gap up/down |
| Market Regime | NIFTY returns, NIFTY above MA50, relative strength |
| Options | PCR, max pain, OI buildup, IV percentile (NSE scraper) |
| Fundamentals | PE, EPS, book value, sector (investment horizon) |
| Macro | Global index context |
| Intraday-specific | VWAP distance, session progress, `is_opening`, `is_closing` |

### Model Stack

```
XGBoost ──────┐
Random Forest ─┤
LSTM ──────────┤──► Ridge Meta-Stacker ──► Final p_bull
Trend Forecast ┘     (learns per-model weights)
```

**Label creation:** Binary `BULLISH / BEARISH` based on forward return vs adaptive threshold. Walk-forward validation with `TimeSeriesSplit` to prevent data leakage.

**Signal thresholds:**

| p_bull | Action |
|--------|--------|
| ≥ 0.62 | STRONG BUY |
| ≥ 0.55 | BUY |
| 0.45 – 0.55 | NO TRADE |
| ≤ 0.45 | SELL |
| ≤ 0.38 | STRONG SELL |

### Prediction Lifecycle

```
Prediction created → saved to DB
  ↓
APScheduler waits until horizon expires
  ↓
Actual price fetched from market
  ↓
Direction correct? Target hit? Error %?
  ↓
Evaluation stored → feedback_engine classifies failure
  ↓
If rolling metrics degrade → offline_retrainer builds candidate
  ↓
Candidate vs active model compared → accept only if metrics improve
```

---

## 🚀 Quick Start

### Prerequisites

- Python 3.10+
- Node.js 18+
- [Ollama](https://ollama.ai) (optional — chatbot works without it)

### 1. Clone

```bash
git clone https://github.com/harry9855/argus.git
cd argus
```

### 2. Backend Setup

```bash
cd argus_backend

# Create and activate virtual environment
python -m venv venv

# Windows
venv\Scripts\activate
# macOS/Linux
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Create .env file
cp .env.example .env
# Edit .env with your API keys (see Environment Variables section)

# Start the backend
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

### 3. Frontend Setup

```bash
cd argus_v2

# Install dependencies
npm install

# Optional: create .env.local
echo "NEXT_PUBLIC_API_URL=http://localhost:8000" > .env.local
echo "NEXT_PUBLIC_WS_URL=ws://localhost:8000" >> .env.local

# Start the frontend
npm run dev
```

### 4. (Optional) Ollama for Chatbot

```bash
# Install Ollama from https://ollama.ai
ollama pull qwen2.5:3b
ollama pull nomic-embed-text
```

### 5. Open

| Service | URL |
|---------|-----|
| Frontend | http://localhost:3000 |
| API Docs (Swagger) | http://localhost:8000/docs |
| API Docs (ReDoc) | http://localhost:8000/redoc |

---

## ⚙️ Environment Variables

Create `argus_backend/.env`:

```env
# Database
DATABASE_URL=sqlite:///./argus.db

# News APIs (optional — app works without them)
NEWS_API_KEY=your_key_here
NEWSDATA_API_KEY=your_key_here
GNEWS_API_KEY=your_key_here

# Ollama (optional — chatbot falls back to deterministic summaries)
OLLAMA_URL=http://localhost:11434
OLLAMA_CHAT_MODEL=qwen2.5:3b
OLLAMA_EMBED_MODEL=nomic-embed-text

# CORS
CORS_ORIGINS=http://localhost:3000

# Cache (set to false to use in-memory cache)
USE_REDIS=false
```

---

## 📡 API Reference

### Market

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/market/quote/{symbol}` | Single live quote |
| GET | `/api/market/quotes?symbols=X,Y` | Batch quotes |
| GET | `/api/market/ohlcv/{symbol}?timeframe=3M` | OHLCV candles |
| GET | `/api/market/indices` | NIFTY / SENSEX / BANKNIFTY |
| GET | `/api/market/search?q=rel` | Symbol search |

### AI & ML

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/ai/intraday-predict/{symbol}?horizon=TODAY` | Intraday ML prediction |
| GET | `/api/ai/smart-predict/{symbol}?horizon=1M` | Swing / investment prediction |
| GET | `/api/ai/signals/{symbol}` | Technical signals (RSI, MACD, etc.) |
| GET | `/api/ai/sentiment` | Market sentiment score |
| GET | `/api/ai/ml/status` | ML dependency status |

**Valid intraday horizons:** `TODAY`, `TOMORROW`

**Valid swing/investment horizons:** `1W`, `1M`, `3M`, `6M`, `1Y`, `2Y`, `3Y`, `5Y`

### Monitoring

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/monitoring/dashboard` | Full monitor summary |
| GET | `/api/monitoring/predictions` | Saved prediction records |
| GET | `/api/monitoring/evaluations` | Actual vs predicted results |
| GET | `/api/monitoring/accuracy` | Aggregate accuracy stats |
| GET | `/api/monitoring/model-versions` | Model registry |
| POST | `/api/monitoring/retrain` | Trigger offline retraining |

### Chat

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/chat/query` | Chat with ARGUS context + Ollama |
| GET | `/api/chat/status` | Ollama + RAG + memory status |
| POST | `/api/chat/rag/reindex` | Rebuild RAG documents |

### Portfolio

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/portfolio/` | Full portfolio snapshot |
| POST | `/api/portfolio/trade` | Place paper trade |
| POST | `/api/portfolio/add-position` | Add manual holding |
| GET | `/api/portfolio/trades` | Trade history |

### WebSocket

```
ws://localhost:8000/ws/market
```

```json
{
  "type": "TICK",
  "payload": {
    "symbol": "RELIANCE",
    "ltp": 2850.0,
    "change": 12.5,
    "change_percent": 0.44,
    "volume": 1234567,
    "timestamp": "2024-01-15T10:30:00"
  }
}
```

---

## 🗂 Project Structure

```
argus/
│
├── argus_backend/                # Python FastAPI backend
│   ├── main.py                   # App startup, routers, scheduler
│   ├── core/
│   │   ├── config.py             # Environment settings
│   │   ├── database.py           # SQLAlchemy tables + session
│   │   └── cache.py              # In-memory cache abstraction
│   ├── routers/                  # All API route files
│   ├── ml/
│   │   ├── engine.py             # Online prediction engine (60+ features)
│   │   ├── offline_retrainer.py  # Guarded artifact retraining
│   │   ├── artifact_store.py     # Model save/load/registry
│   │   └── nse_scraper.py        # NSE options chain
│   ├── services/
│   │   ├── prediction_tracker.py # Save + evaluate predictions
│   │   ├── feedback_engine.py    # Failure analysis + retrain decisions
│   │   └── news_service.py       # News fetch + sentiment scoring
│   └── models/
│       └── schemas.py            # Pydantic request/response models
│
└── argus_v2/                     # Next.js 14 frontend
    ├── app/                      # File-based routes (15 pages)
    │   ├── page.tsx              # Market Command Center
    │   ├── ai-predictions/       # Prediction terminal
    │   ├── model-monitor/        # Model performance dashboard
    │   ├── ai-chatbot/           # RAG chatbot
    │   ├── portfolio/            # Portfolio tracker
    │   ├── paper-trading/        # Practice trading
    │   ├── wealth-management/    # Personal finance
    │   ├── alerts-center/        # Price/RSI/volume alerts
    │   ├── technical-analysis/   # Indicator confluence
    │   └── fundamental-analysis/ # Company metrics
    ├── components/
    │   ├── charts/               # Candlestick, area, line, volume, MasterChart
    │   ├── layout/               # Sidebar, TopBar, TopBarWrapper
    │   ├── market/               # MarketWidgets, SymbolSearch
    │   └── ui/                   # Card, Badge, Spinner, Tabs, Skeleton
    └── lib/
        ├── api/index.ts          # Centralized fetch wrappers
        ├── hooks/index.ts        # useAsync, useLivePrices, useWatchlist, ...
        ├── store/index.ts        # Zustand global state
        └── types/index.ts        # TypeScript interfaces
```

---

## 🛢 Database Schema

Key tables in `argus.db`:

| Table | Purpose |
|-------|---------|
| `watchlist` | Tracked symbols with permanent index rows |
| `prediction_records` | Every prediction with full context snapshot |
| `prediction_evaluations` | Actual vs predicted after horizon expires |
| `prediction_errors` | Failed predictions with root-cause analysis |
| `failure_patterns` | Aggregated recurring failure causes |
| `model_versions` | Model artifact registry with metrics |
| `retraining_logs` | Accept/reject history for retrain attempts |
| `oi_snapshots` | NSE options chain history (PCR, max pain, IV) |
| `news_articles` | Scraped headlines with sentiment scores |
| `positions` / `trades` / `cash` | Portfolio and paper trading state |
| `alerts` | Price/RSI/volume alert rules |
| `wealth_*` (10 tables) | Full wealth management data model |
| `chat_history` / `conversation_memory` | Chatbot memory |

---

## 🗓 Background Scheduler

APScheduler runs 4 jobs automatically:

| Job | Interval | Purpose |
|-----|----------|---------|
| Alert checker | Every 60 s | Evaluate all active alert conditions |
| Prediction evaluator | Every 30 min | Score expired predictions against actual prices |
| News refresher | Every 15 min | Fetch and score latest headlines |
| OI snapshotter | Every 15 min | Capture NSE options chain state |

---

## 🛣 Roadmap

- [ ] Authentication and multi-user support
- [ ] PostgreSQL migration for production
- [ ] Redis cache layer
- [ ] Dockerfiles for one-command deployment
- [ ] Alembic database migrations
- [ ] Backtesting engine with historical trade simulation
- [ ] Mobile-responsive PWA
- [ ] Broker API integration (Zerodha Kite / Upstox)
- [ ] LightGBM and CatBoost added to ensemble
- [ ] Options strategy screener

---

## ⚠️ Disclaimer

ARGUS is a **research and educational tool**. Predictions are ML model outputs, not financial advice. Always do your own analysis before making any investment decisions. Past model accuracy does not guarantee future performance.

---

## 🤝 Contributing

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/your-feature`)
3. Commit your changes (`git commit -m 'Add your feature'`)
4. Push to the branch (`git push origin feature/your-feature`)
5. Open a Pull Request

---

## 📄 License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

---

<div align="center">

Built with ❤️ for Indian markets by [Hardik Jain](https://github.com/harry9855)

⭐ Star this repo if you find it useful!

</div>
