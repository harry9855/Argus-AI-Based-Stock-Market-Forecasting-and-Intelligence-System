'use client';

import { useState, useCallback } from 'react';
import {
  Brain, Zap, TrendingUp, TrendingDown, RefreshCw,
  BarChart2, Target, Activity, AlertCircle, CheckCircle,
  ChevronDown, ChevronUp, Info
} from 'lucide-react';
import { Card, MetricCard, Badge, ProgressBar, SignalBadge, SectionHeader, Skeleton } from '@/components/ui';
import { useWatchlist } from '@/lib/hooks';

// ─── Types ────────────────────────────────────────────────────────────────────

interface PerClassMetrics {
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

interface MLMetrics {
  accuracy: number;
  precision_macro: number;
  recall_macro: number;
  f1_macro: number;
  f1_weighted: number;
  roc_auc_macro: number | null;
  confusion_matrix: number[][];
  per_class: Record<string, PerClassMetrics>;
  model_comparison: Record<string, number>;
  cv_folds: number;
  cv_strategy: string;
}

interface MLResult {
  symbol: string;
  trained_at: string;
  data_rows: number;
  training_rows: number;
  class_distribution: Record<string, number>;
  lookahead_days: number;
  latest_signal: 'BUY' | 'SELL' | 'SHORT' | 'HOLD';
  confidence: number;
  proba: Record<string, number>;
  metrics: MLMetrics;
  feature_importance: { feature: string; importance: number }[];
  model_summary: {
    models_used: string[];
    ensemble_weights: Record<string, number>;
    feature_count: number;
    label_encoding: Record<string, string>;
    signal_thresholds: Record<string, string>;
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

const SIGNAL_COLORS: Record<string, string> = {
  BUY:   'text-green-400',
  SELL:  'text-red-400',
  SHORT: 'text-orange-400',
  HOLD:  'text-yellow-400',
};
const SIGNAL_BG: Record<string, string> = {
  BUY:   'bg-green-500/15 border-green-500/30',
  SELL:  'bg-red-500/15 border-red-500/30',
  SHORT: 'bg-orange-500/15 border-orange-500/30',
  HOLD:  'bg-yellow-500/15 border-yellow-500/30',
};

const LABEL_NAMES = ['HOLD', 'BUY', 'SELL', 'SHORT'];
const LABEL_COLORS = ['#eab308', '#22c55e', '#ef4444', '#f97316'];

function pct(v: number) { return (v * 100).toFixed(1) + '%'; }
function fmt4(v: number) { return v.toFixed(4); }
function scoreColor(v: number) {
  if (v >= 0.75) return 'text-green-400';
  if (v >= 0.60) return 'text-yellow-400';
  return 'text-red-400';
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function ConfusionMatrix({ matrix }: { matrix: number[][] }) {
  const labels = LABEL_NAMES;
  const maxVal = Math.max(...matrix.flat());
  return (
    <div>
      <p className="text-xs text-text-muted mb-3">
        Rows = Actual class · Columns = Predicted class · Diagonal = correct predictions
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="text-text-muted text-left pr-3 pb-2 font-normal">Actual ↓ / Pred →</th>
              {labels.map((l, i) => (
                <th key={l} className="text-center pb-2 font-semibold px-2"
                    style={{ color: LABEL_COLORS[i] }}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.map((row, ri) => (
              <tr key={ri}>
                <td className="pr-3 py-1 font-semibold" style={{ color: LABEL_COLORS[ri] }}>
                  {labels[ri]}
                </td>
                {row.map((val, ci) => {
                  const isCorrect = ri === ci;
                  const intensity = maxVal > 0 ? val / maxVal : 0;
                  const bg = isCorrect
                    ? `rgba(34,197,94,${0.1 + intensity * 0.5})`
                    : val > 0 ? `rgba(239,68,68,${0.05 + intensity * 0.3})` : 'transparent';
                  return (
                    <td key={ci} className="text-center py-1 px-2 font-mono rounded"
                        style={{ background: bg }}>
                      <span className={isCorrect ? 'text-green-400 font-bold' : 'text-text-secondary'}>
                        {val}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PerClassTable({ perClass }: { perClass: Record<string, PerClassMetrics> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-text-muted">
            <th className="text-left pb-2 font-normal">Class</th>
            <th className="text-center pb-2 font-normal">Precision</th>
            <th className="text-center pb-2 font-normal">Recall</th>
            <th className="text-center pb-2 font-normal">F1</th>
            <th className="text-center pb-2 font-normal">Support</th>
          </tr>
        </thead>
        <tbody>
          {LABEL_NAMES.map((name, i) => {
            const m = perClass[name];
            if (!m) return null;
            return (
              <tr key={name} className="border-t border-border-subtle">
                <td className="py-2 font-semibold" style={{ color: LABEL_COLORS[i] }}>{name}</td>
                <td className="text-center py-2 font-mono">
                  <span className={scoreColor(m.precision)}>{pct(m.precision)}</span>
                </td>
                <td className="text-center py-2 font-mono">
                  <span className={scoreColor(m.recall)}>{pct(m.recall)}</span>
                </td>
                <td className="text-center py-2 font-mono">
                  <span className={scoreColor(m.f1)}>{pct(m.f1)}</span>
                </td>
                <td className="text-center py-2 font-mono text-text-muted">{m.support}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ModelComparison({ comparison }: { comparison: Record<string, number> }) {
  const sorted = Object.entries(comparison).sort((a, b) => b[1] - a[1]);
  const best = sorted[0]?.[0];
  return (
    <div className="space-y-3">
      {sorted.map(([model, f1]) => (
        <div key={model}>
          <div className="flex justify-between items-center mb-1">
            <span className="text-xs text-text-secondary flex items-center gap-1">
              {model}
              {model === 'Ensemble' && <span className="text-accent-purple text-[10px]">★ FINAL</span>}
              {model === best && model !== 'Ensemble' && <span className="text-yellow-400 text-[10px]">best single</span>}
            </span>
            <span className={`text-xs font-mono font-semibold ${scoreColor(f1)}`}>{pct(f1)}</span>
          </div>
          <div className="h-1.5 bg-bg-tertiary rounded-full">
            <div
              className="h-1.5 rounded-full transition-all"
              style={{
                width: `${f1 * 100}%`,
                background: model === 'Ensemble'
                  ? 'linear-gradient(90deg, #a855f7, #6366f1)'
                  : model === best ? '#eab308' : '#4b5563'
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function FeatureImportanceChart({ features }: { features: { feature: string; importance: number }[] }) {
  const top = features.slice(0, 12);
  const maxImp = top[0]?.importance ?? 1;
  return (
    <div className="space-y-2">
      {top.map(({ feature, importance }, i) => (
        <div key={feature} className="flex items-center gap-2">
          <span className="text-[10px] text-text-muted w-4 text-right">{i + 1}</span>
          <span className="text-xs text-text-secondary w-32 truncate font-mono">{feature}</span>
          <div className="flex-1 h-1.5 bg-bg-tertiary rounded-full">
            <div
              className="h-1.5 rounded-full"
              style={{
                width: `${(importance / maxImp) * 100}%`,
                background: `hsl(${260 - i * 12}, 70%, 60%)`
              }}
            />
          </div>
          <span className="text-[10px] font-mono text-text-muted w-12 text-right">
            {(importance * 100).toFixed(3)}%
          </span>
        </div>
      ))}
    </div>
  );
}

function ProbabilityBar({ proba }: { proba: Record<string, number> }) {
  return (
    <div className="space-y-2">
      {LABEL_NAMES.map((label, i) => {
        const val = proba[label] ?? 0;
        return (
          <div key={label} className="flex items-center gap-2">
            <span className="text-xs font-semibold w-10" style={{ color: LABEL_COLORS[i] }}>{label}</span>
            <div className="flex-1 h-2 bg-bg-tertiary rounded-full">
              <div
                className="h-2 rounded-full transition-all"
                style={{ width: `${val}%`, background: LABEL_COLORS[i] }}
              />
            </div>
            <span className="text-xs font-mono text-text-secondary w-12 text-right">{val.toFixed(1)}%</span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function MLPredictions() {
  const [selected, setSelected] = useState('RELIANCE');
  const [result, setResult]     = useState<MLResult | null>(null);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  const { data: watchlist } = useWatchlist();
  const stocks = watchlist?.filter(s => !s.symbol.startsWith('^')) || [];

  const train = useCallback(async (sym: string, force = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `${API_URL}/api/ai/ml/predict/${sym}${force ? '?force_retrain=true' : ''}`,
        { signal: AbortSignal.timeout(120_000) }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: 'Request failed' }));
        const msg = typeof err.detail === 'object'
          ? err.detail.error || JSON.stringify(err.detail)
          : err.detail;
        throw new Error(msg);
      }
      const data: MLResult = await res.json();
      setResult(data);
    } catch (e: any) {
      setError(e.message || 'Training failed');
    } finally {
      setLoading(false);
    }
  }, []);

  const sig     = result?.latest_signal ?? 'HOLD';
  const metrics = result?.metrics;

  return (
    <div className="space-y-5">

      {/* Header */}
      <div className="fade-in flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Brain size={16} className="text-accent-purple" />
            <span className="text-text-muted text-xs uppercase tracking-wider">Step 6 · ML Engine</span>
          </div>
          <h1 className="font-display font-bold text-2xl text-text-primary">ML Predictions</h1>
          <p className="text-text-secondary text-sm">
            Random Forest + XGBoost + Logistic Regression ensemble · Walk-forward CV · 60+ features
          </p>
        </div>
      </div>

      {/* Stock selector + Train button */}
      <Card padding="sm" className="fade-in fade-in-1">
        <div className="flex flex-wrap gap-2 mb-3">
          {stocks.length === 0 && (
            <p className="text-xs text-text-muted py-1">Add stocks from the Dashboard first</p>
          )}
          {stocks.map(s => (
            <button key={s.symbol} onClick={() => { setSelected(s.symbol); setResult(null); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                selected === s.symbol
                  ? 'bg-accent-purple/15 border-accent-purple/40 text-accent-purple'
                  : 'border-border-subtle text-text-secondary hover:text-text-primary hover:bg-bg-hover'
              }`}>
              {s.symbol}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => train(selected, false)}
            disabled={loading || !selected}
            className="btn btn-primary flex items-center gap-2 text-sm disabled:opacity-50"
          >
            {loading ? (
              <><RefreshCw size={13} className="animate-spin" /> Training… (up to 90s)</>
            ) : (
              <><Brain size={13} /> Train & Predict {selected}</>
            )}
          </button>
          {result && (
            <button onClick={() => train(selected, true)} disabled={loading}
              className="btn btn-ghost text-xs flex items-center gap-1 disabled:opacity-50">
              <RefreshCw size={11} /> Force Retrain
            </button>
          )}
          {loading && (
            <p className="text-xs text-text-muted">
              Fetching 5y data → engineering 60+ features → training 3 models → evaluating with {5}-fold CV…
            </p>
          )}
        </div>
      </Card>

      {/* Error */}
      {error && (
        <Card className="fade-in border border-red-500/30 bg-red-500/5">
          <div className="flex gap-3 items-start">
            <AlertCircle size={16} className="text-red-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-red-400">Training Error</p>
              <p className="text-xs text-text-secondary mt-1">{error}</p>
              {error.includes('scikit-learn') || error.includes('xgboost') ? (
                <div className="mt-2 font-mono text-xs bg-bg-secondary rounded p-2 text-text-muted">
                  pip install scikit-learn xgboost --break-system-packages
                </div>
              ) : null}
            </div>
          </div>
        </Card>
      )}

      {/* Install hint when no result yet */}
      {!result && !loading && !error && (
        <Card className="fade-in border border-border-subtle bg-bg-secondary/50">
          <div className="space-y-3">
            <p className="text-sm font-semibold text-text-primary flex items-center gap-2">
              <Info size={14} className="text-accent-purple" /> Before training, install ML dependencies
            </p>
            <div className="font-mono text-xs bg-bg-primary rounded p-3 text-green-400 space-y-1">
              <p># In your virtual environment (venv\Scripts\activate)</p>
              <p>pip install scikit-learn==1.5.2 xgboost==2.1.1 --break-system-packages</p>
            </div>
            <p className="text-xs text-text-muted">
              Then select a stock above and click <strong>Train & Predict</strong>.
              Training uses 5 years of NSE data and takes ~30–90 seconds per stock.
            </p>
          </div>
        </Card>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 fade-in">
          {[1,2,3,4].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}
        </div>
      )}

      {/* Results */}
      {result && !loading && (
        <>
          {/* Signal + top metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 fade-in">
            {/* Signal card */}
            <div className={`rounded-xl border p-4 ${SIGNAL_BG[sig]}`}>
              <p className="text-xs text-text-muted mb-1">ML Signal</p>
              <p className={`text-3xl font-bold font-mono ${SIGNAL_COLORS[sig]}`}>{sig}</p>
              <p className="text-xs text-text-muted mt-1">{result.confidence.toFixed(1)}% confidence</p>
            </div>

            <MetricCard title="Accuracy"
              value={pct(metrics?.accuracy ?? 0)}
              icon={<CheckCircle size={15} />}
              highlight={!!metrics && metrics.accuracy > 0.6}
            />
            <MetricCard title="F1 Score (macro)"
              value={pct(metrics?.f1_macro ?? 0)}
              icon={<Activity size={15} />}
            />
            <MetricCard title="ROC-AUC"
              value={metrics?.roc_auc_macro != null ? pct(metrics.roc_auc_macro) : 'N/A'}
              icon={<BarChart2 size={15} />}
            />
          </div>

          {/* Secondary metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 fade-in fade-in-1">
            <MetricCard title="Precision (macro)"    value={pct(metrics?.precision_macro ?? 0)} icon={<Target size={15} />} />
            <MetricCard title="Recall (macro)"       value={pct(metrics?.recall_macro ?? 0)}    icon={<TrendingUp size={15} />} />
            <MetricCard title="F1 Weighted"          value={pct(metrics?.f1_weighted ?? 0)}     icon={<Activity size={15} />} />
            <MetricCard title="CV Strategy"
              value={`${metrics?.cv_folds}-Fold`}
              subtitle={metrics?.cv_strategy}
              icon={<Brain size={15} />}
            />
          </div>

          {/* Probability bars + Model comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 fade-in fade-in-2">
            <Card>
              <SectionHeader title="Signal Probabilities" subtitle="Ensemble output for today's data" />
              <ProbabilityBar proba={result.proba} />
            </Card>
            <Card>
              <SectionHeader title="Model Comparison (F1 Macro)" subtitle="Individual model vs ensemble" />
              {metrics?.model_comparison && <ModelComparison comparison={metrics.model_comparison} />}
            </Card>
          </div>

          {/* Confusion Matrix + Per-class metrics */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 fade-in fade-in-3">
            <Card>
              <SectionHeader title="Confusion Matrix" subtitle="Walk-forward cross-validation results" />
              {metrics?.confusion_matrix && <ConfusionMatrix matrix={metrics.confusion_matrix} />}
            </Card>
            <Card>
              <SectionHeader title="Per-Class Metrics" subtitle="Precision · Recall · F1 per signal type" />
              {metrics?.per_class && <PerClassTable perClass={metrics.per_class} />}
            </Card>
          </div>

          {/* Feature Importance */}
          <Card className="fade-in fade-in-4">
            <SectionHeader title="Top Feature Importance" subtitle="Average of Random Forest + XGBoost importances (top 12)" />
            {result.feature_importance && <FeatureImportanceChart features={result.feature_importance} />}
          </Card>

          {/* Collapsible details */}
          <Card className="fade-in fade-in-4">
            <button
              onClick={() => setShowDetails(v => !v)}
              className="w-full flex items-center justify-between text-sm font-semibold text-text-primary"
            >
              <span className="flex items-center gap-2">
                <Info size={14} className="text-accent-purple" /> Model & Training Details
              </span>
              {showDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {showDetails && (
              <div className="mt-4 space-y-4">
                {/* Model summary */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="text-text-muted mb-2 font-semibold uppercase tracking-wider text-[10px]">Models Used</p>
                    {result.model_summary.models_used.map(m => (
                      <div key={m} className="flex items-center gap-2 py-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-accent-purple" />
                        <span className="text-text-secondary">{m}</span>
                      </div>
                    ))}
                    <div className="mt-2">
                      <p className="text-text-muted mb-1">Ensemble weights:</p>
                      {Object.entries(result.model_summary.ensemble_weights).map(([m, w]) => (
                        <p key={m} className="text-text-secondary font-mono">{m}: {(w * 100).toFixed(0)}%</p>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-text-muted mb-2 font-semibold uppercase tracking-wider text-[10px]">Signal Thresholds</p>
                    {Object.entries(result.model_summary.signal_thresholds).map(([s, t]) => (
                      <div key={s} className="flex items-start gap-2 py-0.5">
                        <span className={`font-semibold w-10 shrink-0 ${SIGNAL_COLORS[s]}`}>{s}</span>
                        <span className="text-text-muted">{t}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Class distribution */}
                <div>
                  <p className="text-text-muted mb-2 font-semibold uppercase tracking-wider text-[10px]">
                    Training Data ({result.training_rows} rows from {result.data_rows} days · lookahead {result.lookahead_days}d)
                  </p>
                  <div className="flex gap-4 flex-wrap">
                    {Object.entries(result.class_distribution).map(([cls, n], i) => (
                      <div key={cls} className="flex items-center gap-1.5 text-xs">
                        <span className="w-2 h-2 rounded-full" style={{ background: LABEL_COLORS[i] }} />
                        <span style={{ color: LABEL_COLORS[i] }}>{cls}</span>
                        <span className="text-text-muted">({n})</span>
                      </div>
                    ))}
                  </div>
                </div>

                <p className="text-xs text-text-muted">
                  Trained at: {new Date(result.trained_at).toLocaleString('en-IN')} ·{' '}
                  {result.model_summary.feature_count} features engineered from OHLCV
                </p>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
