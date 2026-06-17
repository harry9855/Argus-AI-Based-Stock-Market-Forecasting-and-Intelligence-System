'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, BarChart2, Brain, CheckCircle, Gauge,
  Newspaper, RefreshCw, Shield, Target, TrendingDown, TrendingUp, Zap,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { MasterChart } from '@/components/charts';
import { SymbolSearch } from '@/components/market/SymbolSearch';
import { Badge, Card, ProgressBar, SectionHeader, SignalBadge, Skeleton, Tabs } from '@/components/ui';
import { aiApi } from '@/lib/api';
import { useLivePrices, useOHLCV, useSignals, useWatchlist } from '@/lib/hooks';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

type EngineMode = 'intraday' | 'swing' | 'investment';
type IntradayHorizon = 'TODAY' | 'TOMORROW';

type SmartPrediction = {
  symbol: string;
  horizon_key: string;
  horizon_label?: string;
  current_price: number;
  target_price: number;
  signal: 'BULLISH' | 'BEARISH';
  action: 'STRONG_BUY' | 'BUY' | 'NO_TRADE' | 'SELL' | 'STRONG_SELL';
  confidence: number;
  p_bullish: number;
  p_bearish: number;
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH';
  news_sentiment_score?: number;
  global_market_sentiment?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  key_signal?: string;
  recommendation?: string;
  probability?: number;
  entry_price?: number;
  stop_loss?: number;
  target_1?: number;
  target_2?: number;
  target_3?: number;
  risk_reward?: number;
  expected_eod_price?: number;
  expected_holding_period?: string;
  trade_quality_score?: number;
  market_bias?: string;
  explainability?: { feature: string; stance: 'Bullish' | 'Neutral' | 'Bearish'; impact: number; value: number }[];
  metrics?: {
    ensemble_accuracy?: number;
    ensemble_auc?: number;
    ensemble_f1?: number;
    cv_folds?: number;
    xgb_accuracy?: number;
    rf_accuracy?: number | null;
    lstm_accuracy?: number | null;
    ridge_stacker?: string[];
  };
  feature_importance?: { feature: string; importance: number }[];
  oi_context?: Record<string, any>;
  model_summary?: {
    models?: string[];
    feature_count?: number;
    news_sentiment_used?: boolean;
  };
  from_cache?: boolean;
};

type Contribution = {
  name: string;
  stance: 'Bullish' | 'Neutral' | 'Bearish';
  score: number;
  detail: string;
};

const ENGINE_TABS = ['Intraday', 'Swing', 'Investment'];
const SWING_HORIZONS = ['1W', '1M', '3M', '6M'];
const INVESTMENT_HORIZONS = ['1Y', '2Y', '3Y', '5Y'];
const CHART_OVERLAYS = ['EMA 20', 'EMA 50', 'VWAP', 'Support', 'Resistance', 'Pivot'];

const SECTOR_CONTEXT: Record<string, { rank: number; momentum: number; rel: number }> = {
  IT: { rank: 2, momentum: 68, rel: 1.4 },
  Banking: { rank: 3, momentum: 63, rel: 0.9 },
  Auto: { rank: 5, momentum: 55, rel: 0.3 },
  Pharma: { rank: 4, momentum: 58, rel: 0.6 },
  Energy: { rank: 6, momentum: 49, rel: -0.2 },
  Index: { rank: 1, momentum: 60, rel: 0 },
  Unknown: { rank: 7, momentum: 50, rel: 0 },
};

function fmtRs(value: number | undefined) {
  return `Rs ${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function pct(value: number | undefined) {
  const n = Number(value || 0);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function clamp(value: number, min = 0, max = 100) {
  return Math.max(min, Math.min(max, value));
}

function toneForSignal(signal: string) {
  if (signal.includes('BUY') || signal === 'BULLISH') return 'buy';
  if (signal.includes('SELL') || signal === 'BEARISH') return 'sell';
  return 'amber';
}

function Metric({ label, value, tone = 'neutral' }: { label: string; value: string; tone?: 'buy' | 'sell' | 'amber' | 'blue' | 'neutral' }) {
  const cls = {
    buy: 'border-bull/25 bg-bull/5',
    sell: 'border-bear/25 bg-bear/5',
    amber: 'border-accent-amber/25 bg-accent-amber/5',
    blue: 'border-accent-blue/25 bg-accent-blue/5',
    neutral: 'border-border-subtle bg-bg-secondary',
  }[tone];
  return (
    <div className={`rounded-md border p-3 ${cls}`}>
      <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">{label}</p>
      <p className="mt-1 truncate font-mono text-base font-bold text-text-primary">{value}</p>
    </div>
  );
}

function ema(values: number[], period: number) {
  if (!values.length) return 0;
  const k = 2 / (period + 1);
  return values.reduce((prev, value, index) => (index === 0 ? value : value * k + prev * (1 - k)), values[0]);
}

function buildContributions(signalData: any, news: any, sectorMomentum: number): Contribution[] {
  const signals = signalData?.signals || [];
  const get = (name: string) => signals.find((s: any) => String(s.indicator).toLowerCase().includes(name));
  const asContribution = (name: string, raw: any, detail: string): Contribution => ({
    name,
    stance: raw?.signal === 'BUY' ? 'Bullish' : raw?.signal === 'SELL' ? 'Bearish' : 'Neutral',
    score: raw?.signal === 'BUY' ? raw.strength || 60 : raw?.signal === 'SELL' ? -(raw.strength || 60) : 0,
    detail,
  });

  const sentimentScore = Number(news?.sentiment?.score || 0);
  return [
    asContribution('RSI', get('rsi'), `RSI value ${signalData?.rsi ?? 'NA'}`),
    asContribution('MACD', get('macd'), 'Momentum crossover and histogram pressure'),
    asContribution('Volume', get('obv'), 'OBV and volume participation'),
    { name: 'VWAP', stance: 'Neutral', score: 0, detail: 'VWAP uses intraday data when available; daily fallback is neutral.' },
    asContribution('Trend', get('ema'), `EMA20 ${signalData?.ema20 ?? 'NA'} vs EMA50 ${signalData?.ema50 ?? 'NA'}`),
    asContribution('Support/Resistance', get('pivot'), `Support ${fmtRs(signalData?.s1)} / Resistance ${fmtRs(signalData?.r1)}`),
    {
      name: 'Sentiment',
      stance: sentimentScore > 0.1 ? 'Bullish' : sentimentScore < -0.1 ? 'Bearish' : 'Neutral',
      score: Math.round(sentimentScore * 100),
      detail: `${news?.sentiment?.label || 'NEUTRAL'} from ${news?.sentiment?.article_count || 0} articles`,
    },
    {
      name: 'Sector Strength',
      stance: sectorMomentum >= 60 ? 'Bullish' : sectorMomentum <= 45 ? 'Bearish' : 'Neutral',
      score: Math.round(sectorMomentum - 50),
      detail: `Sector momentum score ${sectorMomentum}/100`,
    },
  ];
}

function buildIntradaySetup(signalData: any, price: number, horizon: IntradayHorizon, contributions: Contribution[]) {
  const buyScore = contributions.reduce((sum, item) => sum + Math.max(item.score, 0), 0);
  const sellScore = Math.abs(contributions.reduce((sum, item) => sum + Math.min(item.score, 0), 0));
  const quality = clamp(50 + (buyScore - sellScore) / 9);
  const signal = quality >= 60 ? 'BUY' : quality <= 42 ? 'SELL' : 'WAIT';
  const direction = signal === 'SELL' ? -1 : 1;
  const entry = price || signalData?.price || 0;
  const dailyRange = Math.abs(Number(signalData?.r1 || entry * 1.008) - Number(signalData?.s1 || entry * 0.992));
  const atr = Math.max(entry * (horizon === 'TODAY' ? 0.006 : 0.009), dailyRange / 3);
  const stop = signal === 'WAIT' ? entry - atr : entry - direction * atr;
  const targets = [entry + direction * atr * 1.4, entry + direction * atr * 2.2, entry + direction * atr * 3.0];
  const rr = Math.abs(targets[1] - entry) / Math.max(Math.abs(entry - stop), 1);
  const probability = clamp(quality + (rr >= 2 ? 6 : 0), 35, 82);
  const expectedEod = signal === 'WAIT' ? entry : targets[0];
  return {
    signal,
    entry,
    stop,
    targets,
    rr,
    probability,
    quality,
    expectedEod,
    marketBias: buyScore > sellScore ? 'Bullish' : sellScore > buyScore ? 'Bearish' : 'Neutral',
    holding: horizon === 'TODAY' ? 'Same trading day' : 'Next session opening to close',
  };
}

function featureRows(result: SmartPrediction | null, contributions: Contribution[]) {
  if (result?.feature_importance?.length) {
    return result.feature_importance.slice(0, 10).map((f) => ({
      feature: f.feature.replaceAll('_', ' '),
      influence: Math.round(f.importance * 1000) / 10,
      tone: 'blue' as const,
    }));
  }
  const total = Math.max(contributions.reduce((sum, item) => sum + Math.abs(item.score), 0), 1);
  return contributions.map((item) => ({
    feature: item.name,
    influence: Math.round(Math.abs(item.score) / total * 100),
    tone: item.stance === 'Bullish' ? 'buy' as const : item.stance === 'Bearish' ? 'sell' as const : 'amber' as const,
  }));
}

function ForecastPath({ current, target }: { current: number; target: number }) {
  const data = Array.from({ length: 10 }).map((_, index) => {
    const t = index / 9;
    const base = current + (target - current) * t;
    return { step: `T+${index}`, base, bull: base * 1.006, bear: base * 0.994 };
  });
  return (
    <ResponsiveContainer width="100%" height={230}>
      <LineChart data={data}>
        <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
        <XAxis dataKey="step" tick={{ fill: '#8896b0', fontSize: 10 }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fill: '#8896b0', fontSize: 10 }} axisLine={false} tickLine={false} width={68} tickFormatter={(v) => `Rs ${Number(v).toFixed(0)}`} />
        <Tooltip contentStyle={{ background: '#0F172A', border: '1px solid #1E293B', borderRadius: 8 }} />
        <Line dataKey="bull" stroke="#10B981" strokeDasharray="4 4" dot={false} strokeWidth={1.5} />
        <Line dataKey="base" stroke="#3B82F6" dot={false} strokeWidth={2.2} />
        <Line dataKey="bear" stroke="#EF4444" strokeDasharray="4 4" dot={false} strokeWidth={1.5} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export default function AIPredictions() {
  const [selected, setSelected] = useState('RELIANCE');
  const [engine, setEngine] = useState<EngineMode>('intraday');
  const [intradayHorizon, setIntradayHorizon] = useState<IntradayHorizon>('TODAY');
  const [modelHorizon, setModelHorizon] = useState('1M');
  const [chartTf, setChartTf] = useState('3M');
  const [activeOverlays, setActiveOverlays] = useState<string[]>(['EMA 20', 'EMA 50', 'Support', 'Resistance']);
  const [prediction, setPrediction] = useState<SmartPrediction | null>(null);
  const [intradayMl, setIntradayMl] = useState<SmartPrediction | null>(null);
  const [news, setNews] = useState<any>(null);
  const [performance, setPerformance] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const { data: watchlist } = useWatchlist();
  const { data: ohlcv, loading: chartLoading } = useOHLCV(selected, chartTf);
  const { data: signalData, loading: signalLoading } = useSignals(selected);
  const livePrices = useLivePrices(watchlist?.map((s) => s.symbol) || []);

  const stocks = (watchlist || []).filter((s) => !s.symbol.startsWith('^'));
  const stock = stocks.find((s) => s.symbol === selected);
  const price = livePrices[selected]?.price || signalData?.price || stock?.price || ohlcv?.at(-1)?.close || 0;
  const sector = stock?.sector || 'Unknown';
  const sectorCtx = SECTOR_CONTEXT[sector] || SECTOR_CONTEXT.Unknown;
  const closes = useMemo(() => (ohlcv || []).map((d) => d.close), [ohlcv]);
  const overlayLevels = useMemo(() => ({
    'EMA 20': ema(closes.slice(-60), 20),
    'EMA 50': ema(closes.slice(-90), 50),
    VWAP: price,
    Support: signalData?.s1 || 0,
    Resistance: signalData?.r1 || 0,
    Pivot: signalData?.pivot || 0,
  }), [closes, price, signalData]);

  const contributions = useMemo(
    () => buildContributions(signalData, news, sectorCtx.momentum),
    [signalData, news, sectorCtx.momentum],
  );
  const modelForFeatures = engine === 'intraday' ? intradayMl : prediction;
  const features = useMemo(() => featureRows(modelForFeatures, contributions), [modelForFeatures, contributions]);
  const modelAvailable = engine === 'intraday' ? Boolean(intradayMl) : Boolean(prediction);
  const engineTitle = engine === 'intraday'
    ? modelAvailable ? 'Intraday AI Prediction Engine' : 'Intraday Model Not Yet Trained'
    : modelAvailable
      ? 'AI Prediction Engine'
      : 'Model Not Yet Trained';
  const intradayProbability = Number(intradayMl?.probability || intradayMl?.confidence || 0);
  const intradayTarget = intradayMl?.expected_eod_price || intradayMl?.target_price || 0;
  const intradayRiskReward = intradayMl?.risk_reward ? `${intradayMl.risk_reward.toFixed(2)}:1` : 'NA';
  const intradayQuality = intradayMl?.trade_quality_score ? `${intradayMl.trade_quality_score.toFixed(0)}/100` : 'NA';
  const expectedTarget = engine === 'intraday' ? intradayTarget || price : prediction?.target_price || price;
  const expectedMove = price ? ((expectedTarget - price) / price) * 100 : 0;
  const activePrediction = engine === 'intraday' ? intradayMl : prediction;
  const qualityAccuracy = Number(activePrediction?.metrics?.ensemble_accuracy || 0) * 100 || Number(performance?.accuracy?.direction_accuracy || 0);
  const qualityAuc = Number(activePrediction?.metrics?.ensemble_auc || 0) * 100;
  const qualityF1 = Number(activePrediction?.metrics?.ensemble_f1 || 0) * 100;

  useEffect(() => {
    aiApi.getStockNews(selected, 8).then(setNews).catch(() => setNews(null));
  }, [selected]);

  useEffect(() => {
    fetch(`${API_URL}/api/monitoring/dashboard`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setPerformance)
      .catch(() => setPerformance(null));
  }, []);

  const runPrediction = useCallback(async (force = false) => {
    setError('');
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    try {
      const path = engine === 'intraday'
        ? `/api/ai/intraday-predict/${selected}?horizon=${intradayHorizon}${force ? '&force_retrain=true' : ''}`
        : `/api/ai/smart-predict/${selected}?horizon=${modelHorizon}${force ? '&force_retrain=true' : ''}`;
      const res = await fetch(`${API_URL}${path}`, { signal: ctrl.signal });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ detail: 'Prediction request failed' }));
        const detail = typeof body.detail === 'string' ? body.detail : body.detail?.error || 'Prediction request failed';
        throw new Error(detail);
      }
      const data = await res.json();
      if (engine === 'intraday') setIntradayMl(data);
      else setPrediction(data);
    } catch (err: any) {
      if (err.name !== 'AbortError') setError(err.message || 'Prediction failed');
    } finally {
      setLoading(false);
    }
  }, [engine, intradayHorizon, modelHorizon, selected]);

  useEffect(() => {
    setPrediction(null);
    setIntradayMl(null);
    setError('');
    abortRef.current?.abort();
    if (engine === 'swing') setModelHorizon('1M');
    if (engine === 'investment') setModelHorizon('1Y');
  }, [engine, selected]);

  useEffect(() => {
    setIntradayMl(null);
    setError('');
    abortRef.current?.abort();
  }, [intradayHorizon]);

  useEffect(() => () => abortRef.current?.abort(), []);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <Brain size={16} className="text-accent-blue" />
            <span className="text-xs uppercase tracking-wider text-text-muted">Prediction Research Terminal</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-text-primary">AI Predictions</h1>
          <p className="max-w-4xl text-sm text-text-secondary">
            Actionable price and trend predictions with confidence, key drivers, risk context, and forecast paths.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SymbolSearch onSelect={(symbol) => { setSelected(symbol); setError(''); setPrediction(null); setIntradayMl(null); }} placeholder="Search symbol..." />
      <Badge variant={modelAvailable ? 'buy' : 'neutral'}>{engineTitle}</Badge>
        </div>
      </div>

      <Card>
        <div className="grid gap-4 xl:grid-cols-[0.8fr_1fr_1fr]">
          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-text-muted">Workflow</p>
            <Tabs tabs={ENGINE_TABS} active={engine === 'intraday' ? 'Intraday' : engine === 'swing' ? 'Swing' : 'Investment'} onChange={(tab) => setEngine(tab === 'Intraday' ? 'intraday' : tab === 'Swing' ? 'swing' : 'investment')} />
          </div>
          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-text-muted">Horizon</p>
            {engine === 'intraday' ? (
              <div className="flex flex-wrap gap-2">
                {(['TODAY', 'TOMORROW'] as IntradayHorizon[]).map((h) => (
                  <button key={h} onClick={() => setIntradayHorizon(h)} className={`rounded-md border px-3 py-2 text-xs ${intradayHorizon === h ? 'border-accent-blue/40 bg-accent-blue/15 text-accent-blue' : 'border-border-subtle text-text-secondary hover:bg-bg-hover'}`}>
                    {h === 'TODAY' ? 'Today' : 'Tomorrow'}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {(engine === 'swing' ? SWING_HORIZONS : INVESTMENT_HORIZONS).map((h) => (
                  <button key={h} onClick={() => { setModelHorizon(h); setPrediction(null); }} className={`rounded-md border px-3 py-2 text-xs ${modelHorizon === h ? 'border-accent-blue/40 bg-accent-blue/15 text-accent-blue' : 'border-border-subtle text-text-secondary hover:bg-bg-hover'}`}>
                    {h}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="rounded-md border border-border-subtle bg-bg-secondary p-3">
            <p className="text-sm font-semibold text-text-primary">{engineTitle}</p>
            <p className="mt-1 text-xs text-text-muted">
              {engine === 'intraday'
                ? modelAvailable ? 'Trained intraday ML using recent five-minute bars and walk-forward validation.' : 'Run the intraday model to train or load the current ML output.'
                : modelAvailable
                  ? 'Trained backend model output with confidence and explainability.'
                  : 'Run the model to train or load a prediction. No fabricated output is shown.'}
            </p>
          </div>
        </div>
      </Card>

      <Card padding="sm">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-text-muted">Watchlist</p>
        <div className="flex flex-wrap gap-2">
          {stocks.length === 0 && <p className="text-xs text-text-muted">Add watchlist stocks from Market Command Center.</p>}
          {stocks.map((item) => {
            const chg = livePrices[item.symbol]?.changePercent ?? item.changePercent;
            return (
              <button key={item.symbol} onClick={() => { setSelected(item.symbol); setPrediction(null); setIntradayMl(null); setError(''); }} className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${selected === item.symbol ? 'border-accent-blue/40 bg-accent-blue/15 text-accent-blue' : 'border-border-subtle text-text-secondary hover:bg-bg-hover'}`}>
                <span className="font-bold">{item.symbol}</span>
                <span className={`font-mono ${chg >= 0 ? 'bull' : 'bear'}`}>{pct(chg)}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Metric label="Symbol" value={selected} />
        <Metric label="Price" value={fmtRs(price)} />
        <Metric label={engine === 'intraday' ? 'Trend' : 'Action'} value={engine === 'intraday' ? intradayMl?.signal || 'NOT RUN' : prediction?.action || 'NOT RUN'} tone={toneForSignal(engine === 'intraday' ? intradayMl?.signal || '' : prediction?.action || '') as any} />
        <Metric label="Probability" value={`${engine === 'intraday' ? intradayProbability : prediction?.confidence || 0}%`} tone="blue" />
        <Metric label="Target" value={fmtRs(expectedTarget)} tone={expectedMove >= 0 ? 'buy' : 'sell'} />
        <Metric label="Expected Move" value={pct(expectedMove)} tone={expectedMove >= 0 ? 'buy' : 'sell'} />
        <Metric label="Risk Reward" value={engine === 'intraday' ? intradayRiskReward : prediction ? `${Math.abs(expectedMove / 3).toFixed(2)}:1` : 'NA'} />
        <Metric label="Trade Quality" value={engine === 'intraday' ? intradayQuality : prediction ? `${prediction.confidence.toFixed(0)}/100` : 'NA'} />
      </div>

      <div className="flex flex-wrap gap-2">
        <button onClick={() => runPrediction(false)} disabled={loading} className="btn btn-primary text-xs">
          <Brain size={13} /> {engine === 'intraday' ? 'Run Intraday ML' : 'Run AI Prediction'}
        </button>
        <button onClick={() => runPrediction(true)} disabled={loading} className="btn btn-ghost text-xs">
          <RefreshCw size={13} /> Force Retrain
        </button>
        <span className="rounded-md border border-border-subtle bg-bg-secondary px-3 py-2 text-xs text-text-muted">
          No guaranteed returns. Always validate liquidity, spreads, and market direction.
        </span>
      </div>

          {error && (
        <Card padding="sm" className="border-bear/30">
          <p className="text-sm text-bear"><AlertTriangle size={14} className="mr-2 inline" />{error}</p>
          <p className="mt-1 text-xs text-text-muted">If this says ML engine unavailable, install backend ML dependencies and retry.</p>
        </Card>
      )}

      {loading && <Card><Skeleton className="h-40" /></Card>}

      <div className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
        <Card className={engine === 'intraday' ? 'border-accent-amber/25' : prediction?.signal === 'BULLISH' ? 'border-bull/25' : prediction ? 'border-bear/25' : ''}>
          <SectionHeader title={engine === 'intraday' ? 'Intraday Decision Panel' : 'AI Verdict Panel'} subtitle={engine === 'intraday' ? 'Entry, stop, targets, risk reward, and EOD expectation' : 'Trained horizon model output'} icon={<Zap size={16} className="text-accent-amber" />} />
          {engine === 'intraday' && intradayMl ? (
            <div className="grid grid-cols-2 gap-3">
              <Metric label="Trend" value={intradayMl.signal} tone={toneForSignal(intradayMl.signal) as any} />
              <Metric label="Entry Price" value={fmtRs(intradayMl.entry_price)} />
              <Metric label="Stop Loss" value={fmtRs(intradayMl.stop_loss)} tone="sell" />
              <Metric label="Target 1" value={fmtRs(intradayMl.target_1)} tone="buy" />
              <Metric label="Target 2" value={fmtRs(intradayMl.target_2)} tone="buy" />
              <Metric label="Target 3" value={fmtRs(intradayMl.target_3)} tone="buy" />
              <Metric label="Risk Reward" value={intradayRiskReward} />
              <Metric label="Probability" value={`${intradayProbability.toFixed(0)}%`} />
              <Metric label="Quality Score" value={intradayQuality} />
              <Metric label="Holding Period" value={intradayMl.expected_holding_period || 'Same trading day'} />
              <Metric label="EOD Price" value={fmtRs(intradayMl.expected_eod_price)} />
              <Metric label="Market Bias" value={intradayMl.market_bias || 'Neutral'} tone={intradayMl.market_bias === 'Bullish' ? 'buy' : intradayMl.market_bias === 'Bearish' ? 'sell' : 'amber'} />
            </div>
          ) : engine === 'intraday' ? (
            <div className="rounded-md border border-border-subtle bg-bg-secondary p-4 text-sm text-text-secondary">
              Run Intraday ML to generate entry, stop loss, targets, EOD price, and trend probability.
            </div>
          ) : prediction ? (
            <div className="grid grid-cols-2 gap-3">
              <Metric label="Action" value={prediction.action} tone={toneForSignal(prediction.action) as any} />
              <Metric label="Target Price" value={fmtRs(prediction.target_price)} tone={prediction.signal === 'BULLISH' ? 'buy' : 'sell'} />
              <Metric label="Bullish Prob" value={`${prediction.p_bullish.toFixed(1)}%`} tone="buy" />
              <Metric label="Bearish Prob" value={`${prediction.p_bearish.toFixed(1)}%`} tone="sell" />
              <Metric label="Risk Level" value={prediction.risk_level} />
              <Metric label="Features" value={String(prediction.model_summary?.feature_count || 'NA')} />
            </div>
          ) : (
            <div className="rounded-md border border-border-subtle bg-bg-secondary p-4 text-sm text-text-secondary">
              Model Not Yet Trained. Click Run AI Prediction to use the backend ML model for this symbol and horizon.
            </div>
          )}
        </Card>

        <Card>
          <SectionHeader title={`${selected} Chart`} subtitle="Toggle context overlays; live chart remains unchanged" icon={<BarChart2 size={16} className="text-accent-blue" />} />
          <div className="mb-3 flex flex-wrap gap-2">
            {CHART_OVERLAYS.map((item) => (
              <button key={item} onClick={() => setActiveOverlays((prev) => prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item])} className={`rounded-md border px-2 py-1 text-[10px] ${activeOverlays.includes(item) ? 'border-accent-blue/40 bg-accent-blue/15 text-accent-blue' : 'border-border-subtle text-text-muted'}`}>
                {item}
              </button>
            ))}
          </div>
          {chartLoading ? <Skeleton className="h-80" /> : <MasterChart data={ohlcv || []} symbol={selected} loading={false} onTimeframeChange={setChartTf} />}
          <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3">
            {activeOverlays.map((item) => <Metric key={item} label={item} value={fmtRs((overlayLevels as any)[item])} />)}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
        <Card>
          <SectionHeader title="Why This Signal?" subtitle="Contribution stance and impact score" icon={<Gauge size={16} className="text-accent-blue" />} />
          <div className="space-y-2">
            {contributions.map((item) => (
              <div key={item.name} className="grid grid-cols-[130px_80px_1fr_48px] items-center gap-2 rounded-md border border-border-subtle bg-bg-secondary p-2">
                <span className="text-xs font-semibold text-text-primary">{item.name}</span>
                <Badge variant={item.stance === 'Bullish' ? 'buy' : item.stance === 'Bearish' ? 'sell' : 'neutral'}>{item.stance}</Badge>
                <span className="truncate text-xs text-text-muted">{item.detail}</span>
                <span className="text-right font-mono text-xs text-text-secondary">{item.score > 0 ? '+' : ''}{item.score}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <SectionHeader title="Feature Importance" subtitle="Influence percentage from model or rule contributions" />
          <div className="space-y-2">
            {features.map((item) => (
              <div key={item.feature}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-text-secondary">{item.feature}</span>
                  <span className="font-mono text-text-muted">{item.influence.toFixed(1)}%</span>
                </div>
                <ProgressBar value={item.influence} color={item.tone === 'buy' ? 'green' : item.tone === 'sell' ? 'red' : item.tone === 'amber' ? 'amber' : 'blue'} />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
        <Card>
          <SectionHeader title="News Sentiment" subtitle="Existing news infrastructure with FinBERT fallback support" icon={<Newspaper size={16} className="text-accent-blue" />} />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Metric label="Score" value={`${Number(news?.sentiment?.score || 0).toFixed(2)}`} />
            <Metric label="Positive" value={String(news?.sentiment?.bull || 0)} tone="buy" />
            <Metric label="Negative" value={String(news?.sentiment?.bear || 0)} tone="sell" />
            <Metric label="Articles" value={String(news?.sentiment?.article_count || news?.articles?.length || 0)} />
          </div>
          <div className="mt-3 space-y-2">
            {(news?.articles || []).slice(0, 5).map((article: any) => (
              <div key={article.url || article.headline} className="rounded-md border border-border-subtle bg-bg-secondary p-2">
                <p className="text-xs font-semibold text-text-primary">{article.headline || article.title}</p>
                <p className="mt-1 text-[10px] text-text-muted">{article.source} - {article.sentiment_label || article.sentiment || 'NEUTRAL'}</p>
              </div>
            ))}
            {(!news?.articles || news.articles.length === 0) && <p className="text-xs text-text-muted">No fresh headlines available. News impact is treated as neutral.</p>}
          </div>
        </Card>

        <Card>
          <SectionHeader title="Sector Context" subtitle="Relative strength and whether sector supports trade" icon={<TrendingUp size={16} className="text-bull" />} />
          <div className="grid grid-cols-2 gap-3">
            <Metric label="Sector" value={sector} />
            <Metric label="Sector Rank" value={`#${sectorCtx.rank}`} />
            <Metric label="Momentum" value={`${sectorCtx.momentum}/100`} tone={sectorCtx.momentum >= 60 ? 'buy' : sectorCtx.momentum <= 45 ? 'sell' : 'amber'} />
            <Metric label="Relative Perf" value={pct(sectorCtx.rel)} tone={sectorCtx.rel >= 0 ? 'buy' : 'sell'} />
          </div>
          <div className="mt-4 rounded-md border border-border-subtle bg-bg-secondary p-3 text-sm text-text-secondary">
            {sectorCtx.momentum >= 60 ? 'Sector supports the trade.' : sectorCtx.momentum <= 45 ? 'Sector is a headwind; reduce aggressiveness.' : 'Sector context is neutral.'}
          </div>
          <div className="mt-4 rounded-md border border-border-subtle bg-bg-secondary p-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-text-primary"><Shield size={14} /> Institutional Flows</div>
            <p className="mt-1 text-xs text-text-muted">FII/DII and accumulation data unavailable from current backend. Section hidden from decision score.</p>
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
        <Card>
          <SectionHeader title="Prediction Quality Panel" subtitle="Live model validation with monitoring fallback" icon={<CheckCircle size={16} className="text-bull" />} />
          <div className="grid grid-cols-2 gap-3">
            <Metric label="CV Accuracy" value={`${qualityAccuracy.toFixed(1)}%`} />
            <Metric label="CV AUC" value={qualityAuc ? `${qualityAuc.toFixed(1)}%` : 'NA'} />
            <Metric label="CV F1" value={qualityF1 ? `${qualityF1.toFixed(1)}%` : 'NA'} />
            <Metric label="Evaluated Trades" value={String(performance?.predictions?.evaluated ?? 0)} />
          </div>
          {!activePrediction && (
            <p className="mt-3 text-xs text-text-muted">Run a prediction to see live walk-forward validation metrics. Historical results appear after saved predictions mature.</p>
          )}
          <div className="mt-4">
            <ForecastPath current={price} target={expectedTarget} />
          </div>
        </Card>

        <Card>
          <SectionHeader title="Bull, Bear, Risk" subtitle="Actionable drivers only" icon={<Target size={16} className="text-accent-blue" />} />
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-md border border-bull/25 bg-bull/5 p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-bull"><TrendingUp size={14} /> Bull Case</div>
              <div className="space-y-2">
                {contributions.filter((item) => item.stance === 'Bullish').slice(0, 4).map((item) => (
                  <p key={item.name} className="text-xs text-text-secondary">{item.name}: {item.detail}</p>
                ))}
                {!contributions.some((item) => item.stance === 'Bullish') && <p className="text-xs text-text-muted">No strong bullish driver is active.</p>}
              </div>
            </div>
            <div className="rounded-md border border-bear/25 bg-bear/5 p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-bear"><TrendingDown size={14} /> Bear Case</div>
              <div className="space-y-2">
                {contributions.filter((item) => item.stance === 'Bearish').slice(0, 4).map((item) => (
                  <p key={item.name} className="text-xs text-text-secondary">{item.name}: {item.detail}</p>
                ))}
                {!contributions.some((item) => item.stance === 'Bearish') && <p className="text-xs text-text-muted">No strong bearish driver is active.</p>}
              </div>
            </div>
            <div className="rounded-md border border-accent-amber/25 bg-accent-amber/5 p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-accent-amber"><Shield size={14} /> Risk Factors</div>
              <div className="space-y-2 text-xs text-text-secondary">
                <p>Risk level: {engine === 'intraday' ? intradayMl?.risk_level || 'NA' : prediction?.risk_level || 'NA'}</p>
                <p>News: {news?.sentiment?.label || 'NEUTRAL'} from {news?.sentiment?.article_count || news?.articles?.length || 0} articles</p>
                <p>Market context: {engine === 'intraday' ? intradayMl?.market_bias || 'Neutral' : prediction?.global_market_sentiment || 'NEUTRAL'}</p>
                <p>Stop discipline required before any trade execution.</p>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
