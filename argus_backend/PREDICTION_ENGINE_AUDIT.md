# ARGUS Prediction Engine Audit

Date: 2026-06-01

## What Was Wrong

- Intraday feature generation used `rolling(1, min_periods=2)` for `range_1bar`, which makes pandas raise `min_periods 2 must be <= window 1`.
- The AI Predictions page showed a local rule-based intraday preview before the ML route was run, making the page look actionable even when the intraday model had not trained.
- The AI Predictions page included audit/debug rows such as engine state, news-used status, and cache state. Those belong in Model Monitor.
- Investment horizons were inconsistent: the backend exposed `1Y`, `2Y`, `3Y`, while the frontend showed `6M`, `1Y`, `3Y`.

## What Was Fixed

- Fixed the intraday rolling-window bug by adapting `min_periods` to the active window size.
- Added backend `5Y` support and exposed it through `/api/ai/ml/status`.
- Changed the frontend investment horizon list to `1Y`, `2Y`, `3Y`, `5Y`.
- Removed the AI-page Prediction Audit Log and replaced it with actionable Bull Case, Bear Case, and Risk Factors.
- Stopped showing rule-based intraday trade values as the primary output. The page now asks the user to run Intraday ML before showing entry, stop loss, targets, EOD price, and probability.
- Added optional LSTM sequence modeling for swing and investment horizons when TensorFlow is available.
- Added Ridge meta-stacking for swing predictions over XGBoost, Random Forest, and optional LSTM probabilities.
- Added Ridge meta-stacking for investment predictions over XGBoost and optional LSTM, then blended that stack with the long-term trend forecaster.
- Updated Prediction Quality Panel to show live walk-forward CV metrics from the current prediction response, falling back to historical Model Monitor data.

## Model Selection

The current backend is now a hybrid stacked design:

- Swing horizons use XGBoost, Random Forest, optional LSTM, and a Ridge meta-stacker with walk-forward validation.
- Long horizons use XGBoost, optional LSTM, a Ridge meta-stacker, and the trend forecaster.
- The engine avoids broadcasting live macro, news, and fundamental snapshots over historical rows, which helps prevent data leakage.

LSTM is optional so the backend still runs in environments without TensorFlow. In the project venv, TensorFlow is available.

## Remaining Upgrade Path

- Add persistent offline training scripts for intraday, swing, and investment model artifacts.
- Add separate price regressors if stored model serving is required instead of per-request training.
- Add Model Monitor views for feature importance, drift, model version metrics, and cached prediction state.
- Evaluate CatBoost for intraday once the package is added and enough intraday samples are available.

## Verification

- Backend compile passed.
- Frontend TypeScript check passed.
- Direct intraday feature regression check passed for the previous `window=1` failure path.
