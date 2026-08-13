# Running ARGUS

Two ways: **local** (recommended while developing) or **Docker** (closest to a
real deployment).

---

## Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Python | 3.10+ | 3.11 recommended |
| Node.js | 18+ | 20 recommended |
| Ollama | any | **Optional** — only for the chatbot |
| Docker | any | Only for the container path |

---

## Option A — Local (recommended)

### 1. Backend

```bash
cd argus_v2/argus_backend

# Virtual environment
python -m venv venv
venv\Scripts\activate          # Windows
# source venv/bin/activate     # macOS / Linux

pip install -r requirements.txt

# Configuration
copy .env.example .env         # Windows
# cp .env.example .env         # macOS / Linux

# Create the database schema
alembic upgrade head

# Start
uvicorn main:app --reload --port 8000
```

Backend is now at **http://localhost:8000**, interactive docs at
**http://localhost:8000/docs**.

You will see a large warning saying authentication is disabled. That is expected
for local development — see "Turning on authentication" below.

### 2. Frontend

In a second terminal:

```bash
cd argus_v2/argus_v2
npm install
npm run dev
```

App is at **http://localhost:3000**.

### 3. Chatbot (optional)

```bash
ollama pull qwen2.5:3b
ollama pull nomic-embed-text
ollama serve
```

Without Ollama every other page works; the chatbot falls back to deterministic
summaries rather than failing.

---

## Option B — Docker

```bash
cd argus_v2

# Generate a real signing key
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Create `.env` **next to `docker-compose.yml`**:

```ini
POSTGRES_PASSWORD=pick-a-strong-password
JWT_SECRET_KEY=paste-the-generated-key-here
AUTH_ENABLED=true
NEXT_PUBLIC_API_URL=http://localhost:8000
```

```bash
docker compose up --build
```

Frontend **:3000**, API **:8000**. Migrations run automatically before the
server starts.

Docker enables authentication by default, so the first thing you will see is the
sign-in screen. Register — **the first account created becomes the admin.**

---

## Turning on authentication

Local development runs unauthenticated so the app works out of the box. For
anything reachable beyond your own machine:

```ini
# .env
AUTH_ENABLED=true
JWT_SECRET_KEY=<48+ random characters>
```

The backend **refuses to start** if `AUTH_ENABLED=true` and the key is still the
placeholder — a hardcoded signing key means anyone with the source can forge
tokens for any account.

Restart, open the app, and register. First account = admin.

### Admin vs user

| | User | Admin |
|---|---|---|
| Own watchlist, portfolio, alerts, wealth profile | Yes | Yes |
| Predictions, backtests, chatbot | Yes | Yes |
| Model Monitor dashboards | Yes | Yes |
| **Trigger retraining / deploy models** | No | Yes |
| **Read the audit log** (all users' emails, IPs, failed logins) | No | Yes |

---

## Before a demo

```bash
cd argus_v2/argus_backend

# Pre-train real models so predictions serve instantly and do not need
# a live data fetch. Takes 20-30 minutes, run it the night before.
python scripts/prepare_demo.py --symbols RELIANCE,TCS,INFY,HDFCBANK,ITC --horizons 1M,3M

# Confirm
python scripts/prepare_demo.py --check
```

Full sequence and failure recovery: **`docs/DEMO_RUNBOOK.md`**.

---

## Producing your results

```bash
cd argus_v2/argus_backend

# The evaluation-leak measurement — Table 1 of your results chapter
python scripts/measure_stacker_leak.py --trials 10 --csv leak.csv

# Cost-aware backtest sweep (slow — run overnight)
python scripts/run_backtest.py \
  --symbols RELIANCE,TCS,INFY,HDFCBANK,ITC,SBIN,LT,AXISBANK,MARUTI,WIPRO \
  --csv backtest_results.csv
```

---

## Tests

```bash
cd argus_v2/argus_backend
pytest                    # all 341
pytest -m leakage         # the 25 that matter most
pytest -q --durations=10  # find the slow ones

cd ../argus_v2
npx tsc --noEmit          # frontend typecheck
```

Walk-forward tests fit real models and take ~30 seconds. Everything else runs in
under ten.

---

## Feature flags

All default **off**. Set in `.env`.

| Flag | Turn on when | Why it is off |
|---|---|---|
| `AUTH_ENABLED` | Exposing beyond localhost | Frontend works without login for development |
| `USE_SENTIMENT_FEATURES` | ~90 days of news accumulated | Backfilling old news introduces selection and model bias |
| `AUTO_RETRAIN_ENABLED` | You want weekly unattended retraining | Fitting many models unattended should be a decision |
| `USE_REDIS` | Redis is running | Falls back to an in-process cache |

---

## Optional API keys

Everything works without these.

| Key | Enables | Without it |
|---|---|---|
| `NEWS_API_KEY` / `NEWSDATA_API_KEY` / `GNEWS_API_KEY` | `/api/news` provider search | Returns `data_available: false`. The RSS pipeline in `services/news_service.py` still works with no key and populates the news tables. |

---

## Troubleshooting

**`alembic upgrade head` fails**
Run it from `argus_backend/` — `alembic.ini` lives there.

**"AUTH_ENABLED is true but JWT_SECRET_KEY is..."**
Working as designed. Generate a key:
`python -c "import secrets; print(secrets.token_urlsafe(48))"`

**Predictions take 30+ seconds**
First request for a symbol trains a model. Run `scripts/prepare_demo.py` to
pre-train, or wait — results cache for 6 hours.

**A stock returns `NO_MODEL`**
Not an error. ARGUS declines when a symbol cannot produce a balanced
bullish/bearish training set at the fixed label threshold. The panel explains
which condition failed.

**Quotes show zero / dashboard cards empty**
yfinance is rate-limited or unreachable. ARGUS shows the gap rather than
substituting invented numbers — check the `data_quality` block on any
prediction response.

**Chatbot slow on first message about a stock**
It fetches a real ML prediction, which trains a model if none is cached. Use a
pre-trained symbol.

**429 Too Many Requests**
Rate limiting is working. Auth endpoints allow 10/minute, predictions 20/minute.
Adjust in `.env` if needed.

**Port already in use**
`uvicorn main:app --port 8001` and `npm run dev -- -p 3001`. Update
`NEXT_PUBLIC_API_URL` and `CORS_ORIGINS` to match.

---

## Layout

```
argus_v2/
├── argus_backend/          FastAPI backend
│   ├── core/               config, database, auth, cache, rate limiting
│   ├── ml/                 prediction engine, backtesting, SHAP, options
│   ├── routers/            HTTP endpoints
│   ├── services/           news, audit, sentiment, retraining
│   ├── tests/              341 tests
│   ├── scripts/            backtest, leak measurement, demo prep
│   └── alembic/            migrations
├── argus_v2/               Next.js frontend
│   ├── app/                pages
│   ├── components/         UI
│   └── lib/                API client, hooks, auth
├── docs/                   start at INDEX.md
└── docker-compose.yml
```

---

## Not investment advice

ARGUS is an educational research platform. It holds no SEBI registration and
must not be presented as an advisory service.
