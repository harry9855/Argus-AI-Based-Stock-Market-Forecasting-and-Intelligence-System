# ARGUS Backend v4 — Quick Start

## One-time setup

```bash
cd argus_project\argus_v2
python -m venv venv
venv\Scripts\activate
pip install -r argus_backend\requirements.txt --break-system-packages
pip install scikit-learn xgboost --break-system-packages
```

## Run backend

```bash
cd argus_project\argus_v2
venv\Scripts\activate
cd argus_backend
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

## Run frontend (separate terminal)

```bash
cd argus_project\argus_v2
npm run dev
```

Open: http://localhost:3000
API Docs: http://localhost:8000/docs

## New in v5

### ML Models (lean ensemble)
- XGBoost (70%) + Random Forest (30%) — Short-term
- XGBoost (65%) + Trend Forecaster (35%) — Long-term
- Historical NIFTY regime and relative-strength features
- Neutral forward returns excluded from model fitting
- Live macro, OI, news, and fundamentals kept as response context rather than broadcast over historical rows

### New Features
- **NSE Scraper** — Free options chain data (PCR, Max Pain, OI buildup)
  Works on your Windows machine in India. Falls back gracefully if NSE unreachable.
- **Prediction Tracker** — Every prediction saved to DB automatically
- **Auto-Evaluation** — After horizon expires, system fetches actual price and grades prediction
- **News Service** — RSS feeds from ET Markets + Moneycontrol, sentiment scored
- **Model Monitor page** — Dashboard at /model-monitor showing all accuracy metrics
- **Retraining trigger** — Auto-flags when direction accuracy < 55%

### Scheduled tasks (auto-start with backend)
| Task | Interval |
|------|----------|
| Alert checker | Every 60 seconds |
| Prediction evaluator | Every 30 minutes |
| News RSS refresh | Every 15 minutes |
| OI snapshot | Every 15 minutes |

### New API endpoints
| Endpoint | Description |
|----------|-------------|
| GET /api/monitoring/dashboard | Full monitoring summary |
| GET /api/monitoring/predictions | All saved predictions |
| GET /api/monitoring/evaluations | Actual vs predicted results |
| GET /api/monitoring/accuracy | Accuracy stats |
| GET /api/monitoring/accuracy/by-symbol | Per-stock accuracy |
| GET /api/monitoring/retraining-logs | When/why model retrained |
| GET /api/monitoring/model-versions | All model versions |
| GET /api/monitoring/oi-history/{symbol} | OI snapshot history |

### NSE Options Chain
- PCR (Put-Call Ratio) → BULLISH if PCR < 0.9, BEARISH if > 1.3
- Max Pain price → strike where maximum options expire worthless
- OI Buildup → CALL_BUILDUP / PUT_BUILDUP / BOTH_ADDING / BOTH_UNWINDING
- These features are returned as live prediction context when NSE is reachable
