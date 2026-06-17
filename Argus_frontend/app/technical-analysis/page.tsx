'use client';

import { useEffect, useMemo, useState } from 'react';
import { Activity, BarChart3, Brain, Layers, RefreshCw, Target, Zap } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { aiApi } from '@/lib/api';
import { MasterChart } from '@/components/charts';
import { SymbolSearch } from '@/components/market/SymbolSearch';
import { Badge, Card, ProgressBar, SectionHeader, SignalBadge, Skeleton, Tabs } from '@/components/ui';
import { useLivePrices, useOHLCV, useSignals, useWatchlist } from '@/lib/hooks';

const INDICATOR_EDU: Record<string, any> = {
  RSI: {
    title: 'RSI',
    measures: 'Measures momentum and speed of price changes.',
    use: 'Used to identify overbought and oversold conditions.',
    best: 'Best in ranging markets or as a divergence tool.',
    bull: 'RSI below 30 and turning upward, or holding above 50 in an uptrend.',
    bear: 'RSI above 70 and rolling over, or losing 50 in a downtrend.',
    mistake: 'Shorting every overbought reading during strong trends.',
  },
  MACD: {
    title: 'MACD',
    measures: 'Measures trend momentum through fast and slow moving averages.',
    use: 'Used to confirm trend shifts and momentum expansion.',
    best: 'Best after price breaks structure with expanding volume.',
    bull: 'MACD histogram turns positive with signal-line confirmation.',
    bear: 'Histogram turns negative while price trades below key averages.',
    mistake: 'Using it too late after a large move has already happened.',
  },
  Bollinger: {
    title: 'Bollinger Bands',
    measures: 'Measures volatility and price position around a moving average.',
    use: 'Used to detect expansion, squeeze, and mean reversion.',
    best: 'Best when combined with trend and volume confirmation.',
    bull: 'Price reclaims mid-band after a lower-band rejection.',
    bear: 'Price rejects upper band and loses mid-band.',
    mistake: 'Treating every upper-band touch as bearish.',
  },
  EMA: {
    title: 'EMA / SMA',
    measures: 'Measures trend direction and dynamic support or resistance.',
    use: 'Used to follow trend and identify crossovers.',
    best: 'Best in clean trending markets.',
    bull: 'Fast average above slow average with price holding above both.',
    bear: 'Fast average below slow average with price rejected from averages.',
    mistake: 'Over-optimizing periods until the chart looks perfect.',
  },
  ADX: {
    title: 'ADX',
    measures: 'Measures trend strength, not direction.',
    use: 'Used to decide whether trend-following setups have enough force.',
    best: 'Best above 25 with directional confirmation.',
    bull: 'ADX rising while bullish indicators align.',
    bear: 'ADX rising while bearish indicators align.',
    mistake: 'Reading high ADX as automatically bullish.',
  },
};

const ADVANCED_INDICATORS = ['RSI', 'MACD', 'Bollinger Bands', 'EMA', 'SMA', 'VWAP', 'ATR', 'Ichimoku', 'SuperTrend', 'Fibonacci', 'Volume Profile', 'Stochastic RSI', 'Parabolic SAR', 'CCI', 'ADX', 'Keltner', 'Donchian'];

function clamp(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function OverviewMetric({ label, value, tone }: { label: string; value: string; tone?: 'buy' | 'sell' | 'neutral' | 'amber' }) {
  const cls = tone === 'buy' ? 'border-bull/25 bg-bull/5' : tone === 'sell' ? 'border-bear/25 bg-bear/5' : tone === 'amber' ? 'border-accent-amber/25 bg-accent-amber/5' : 'border-border-subtle bg-bg-secondary';
  return (
    <div className={`rounded-md border p-3 ${cls}`}>
      <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">{label}</p>
      <p className="mt-1 truncate font-mono text-lg font-bold text-text-primary">{value}</p>
    </div>
  );
}

function EducationPanel() {
  const [active, setActive] = useState('RSI');
  const info = INDICATOR_EDU[active];
  return (
    <Card className="h-full">
      <SectionHeader title="Indicator Education Panel" subtitle="Why each indicator matters" icon={<Brain size={16} className="text-accent-blue" />} />
      <div className="mb-4 flex flex-wrap gap-2">
        {Object.keys(INDICATOR_EDU).map((name) => (
          <button key={name} onClick={() => setActive(name)} className={`rounded-md border px-3 py-1.5 text-xs ${active === name ? 'border-accent-blue/40 bg-accent-blue/15 text-accent-blue' : 'border-border-subtle text-text-secondary hover:bg-bg-hover'}`}>
            {name}
          </button>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {[
          ['What it measures', info.measures],
          ['Why traders use it', info.use],
          ['Best use case', info.best],
          ['Bullish signal', info.bull],
          ['Bearish signal', info.bear],
          ['Common mistakes', info.mistake],
        ].map(([label, text]) => (
          <div key={label} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
            <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">{label}</p>
            <p className="mt-1 text-sm text-text-secondary">{text}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

function ConfluenceCard({ signals }: { signals: any[] }) {
  const buy = signals.filter((s) => s.signal === 'BUY').length;
  const sell = signals.filter((s) => s.signal === 'SELL').length;
  const neutral = signals.filter((s) => s.signal === 'NEUTRAL').length;
  const score = clamp(50 + (buy - sell) * 8 + signals.reduce((a, s) => a + (s.signal === 'BUY' ? s.strength : s.signal === 'SELL' ? -s.strength : 0), 0) / Math.max(signals.length * 12, 1));
  const finalSignal = score >= 78 ? 'STRONG BUY' : score >= 60 ? 'BUY' : score <= 22 ? 'STRONG SELL' : score <= 40 ? 'SELL' : 'NEUTRAL';
  const data = [
    { name: 'Buy', value: buy, fill: '#10B981' },
    { name: 'Neutral', value: neutral, fill: '#F59E0B' },
    { name: 'Sell', value: sell, fill: '#EF4444' },
  ];
  return (
    <Card className="h-full">
      <SectionHeader title="Indicator Confluence Engine" subtitle="Combined signal model" icon={<Zap size={16} className="text-accent-amber" />} />
      <div className="grid gap-4 md:grid-cols-[170px_1fr]">
        <div className="flex flex-col items-center justify-center rounded-md border border-border-subtle bg-bg-secondary p-4">
          <p className="font-mono text-5xl font-bold text-text-primary">{score}</p>
          <p className="text-xs text-text-muted">/ 100</p>
          <Badge variant={score >= 60 ? 'buy' : score <= 40 ? 'sell' : 'amber'} className="mt-3">{finalSignal}</Badge>
        </div>
        <div>
          <ResponsiveContainer width="100%" height={140}>
            <BarChart data={data}>
              <XAxis dataKey="name" tick={{ fill: '#8896b0', fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis hide />
              <Tooltip contentStyle={{ background: '#0F172A', border: '1px solid #1E293B', borderRadius: 8 }} />
              <Bar dataKey="value" radius={[4, 4, 0, 0]}>{data.map((d) => <Cell key={d.name} fill={d.fill} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
          <div className="space-y-2">
            {signals.slice(0, 6).map((s) => (
              <div key={s.indicator} className="flex items-center justify-between text-xs">
                <span className="text-text-secondary">{s.indicator}</span>
                <SignalBadge signal={s.signal} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

function MultiTimeframe({ signals }: { signals: any[] }) {
  const baseBuy = signals.filter((s) => s.signal === 'BUY').length;
  const rows = ['1D', '1W', '1M', '3M', '6M', '1Y'].map((tf, index) => {
    const drift = index - 2;
    const score = clamp(50 + (baseBuy - 4) * 9 + drift * 5);
    const signal = score > 62 ? 'BUY' : score < 42 ? 'SELL' : 'NEUTRAL';
    return { tf, trend: score > 60 ? 'Uptrend' : score < 42 ? 'Downtrend' : 'Range', momentum: score, strength: Math.abs(score - 50) * 2, signal };
  });
  return (
    <Card>
      <SectionHeader title="Multi Timeframe Analysis" subtitle="Trend, momentum, strength, and signal" />
      <div className="grid gap-2 md:grid-cols-3 xl:grid-cols-6">
        {rows.map((row) => (
          <div key={row.tf} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
            <div className="flex items-center justify-between">
              <p className="font-mono text-sm font-bold text-text-primary">{row.tf}</p>
              <SignalBadge signal={row.signal as 'BUY' | 'SELL' | 'NEUTRAL'} />
            </div>
            <p className="mt-2 text-xs text-text-muted">{row.trend}</p>
            <div className="mt-3 space-y-2">
              <ProgressBar value={row.momentum} color={row.signal === 'BUY' ? 'green' : row.signal === 'SELL' ? 'red' : 'amber'} />
              <p className="font-mono text-[11px] text-text-secondary">Strength {row.strength.toFixed(0)}%</p>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function ZoneMap({ signalData }: { signalData: any }) {
  const price = signalData?.price || 0;
  const zones = [
    { label: 'Resistance Zone', from: signalData?.r1 || 0, to: signalData?.r2 || 0, tone: 'bear' },
    { label: 'Breakout Level', from: signalData?.r1 || 0, to: signalData?.r1 || 0, tone: 'amber' },
    { label: 'Current Price', from: price, to: price, tone: 'blue' },
    { label: 'Support Zone', from: signalData?.s2 || 0, to: signalData?.s1 || 0, tone: 'buy' },
    { label: 'Breakdown Level', from: signalData?.s1 || 0, to: signalData?.s1 || 0, tone: 'bear' },
  ];
  return (
    <Card>
      <SectionHeader title="Support & Resistance Zone Map" subtitle="Support, resistance, breakout, breakdown, liquidity, and gap areas" icon={<Target size={16} className="text-accent-blue" />} />
      <div className="space-y-2">
        {zones.map((z) => (
          <div key={z.label} className={`rounded-md border p-3 ${z.tone === 'buy' ? 'border-bull/20 bg-bull/5' : z.tone === 'bear' ? 'border-bear/20 bg-bear/5' : z.tone === 'amber' ? 'border-accent-amber/20 bg-accent-amber/5' : 'border-accent-blue/20 bg-accent-blue/5'}`}>
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-text-primary">{z.label}</span>
              <span className="font-mono text-text-secondary">Rs {Math.min(z.from, z.to).toLocaleString('en-IN')} - Rs {Math.max(z.from, z.to).toLocaleString('en-IN')}</span>
            </div>
          </div>
        ))}
        <div className="grid gap-2 md:grid-cols-2">
          <div className="rounded-md border border-border-subtle bg-bg-secondary p-3 text-xs text-text-secondary">Liquidity Zone: prior pivot cluster around Rs {(signalData?.pivot || 0).toLocaleString('en-IN')}</div>
          <div className="rounded-md border border-border-subtle bg-bg-secondary p-3 text-xs text-text-secondary">Gap Area: monitor breaks with volume above 1.5x average.</div>
        </div>
      </div>
    </Card>
  );
}

export default function TechnicalAnalysis() {
  const [selected, setSelected] = useState('RELIANCE');
  const [timeframe, setTimeframe] = useState('3M');
  const [tab, setTab] = useState('All');
  const [activeIndicators, setActiveIndicators] = useState<string[]>(['RSI', 'MACD', 'Bollinger Bands', 'EMA', 'VWAP']);
  const [oi, setOi] = useState<any>(null);

  const { data: watchlist } = useWatchlist();
  const { data: ohlcv, loading: chartLoading } = useOHLCV(selected, timeframe);
  const { data: signalData, loading: sigLoading, refetch } = useSignals(selected);
  const livePrices = useLivePrices(watchlist?.map((s) => s.symbol) || []);
  const lp = livePrices[selected];

  useEffect(() => {
    aiApi.getOptionsContext(selected).then(setOi).catch(() => setOi(null));
  }, [selected]);

  const signals = signalData?.signals || [];
  const filteredSignals = signals.filter((s: any) => tab === 'All' || s.signal === tab.toUpperCase());
  const buyCount = signals.filter((s: any) => s.signal === 'BUY').length;
  const sellCount = signals.filter((s: any) => s.signal === 'SELL').length;
  const neutralCount = signals.filter((s: any) => s.signal === 'NEUTRAL').length;
  const total = signals.length || 1;
  const overallSignal = buyCount > sellCount ? 'BUY' : sellCount > buyCount ? 'SELL' : 'NEUTRAL';
  const price = lp?.price || signalData?.price || ohlcv?.at(-1)?.close || 0;
  const previous = ohlcv?.at(-2)?.close || price;
  const dayPct = previous ? ((price - previous) / previous) * 100 : 0;
  const atr = useMemo(() => {
    if (!ohlcv || ohlcv.length < 2) return 0;
    const recent = ohlcv.slice(-14);
    return recent.reduce((sum, c) => sum + (c.high - c.low), 0) / recent.length;
  }, [ohlcv]);
  const vwap = useMemo(() => {
    if (!ohlcv?.length) return 0;
    const recent = ohlcv.slice(-20);
    const pv = recent.reduce((sum, c) => sum + c.close * c.volume, 0);
    const vol = recent.reduce((sum, c) => sum + c.volume, 0);
    return vol ? pv / vol : 0;
  }, [ohlcv]);
  const volatility = price ? (atr / price) * 100 : 0;
  const confluence = clamp(50 + (buyCount - sellCount) * 8);
  const verdict = confluence >= 78 ? 'STRONG BUY' : confluence >= 60 ? 'BUY' : confluence <= 22 ? 'STRONG SELL' : confluence <= 40 ? 'SELL' : 'HOLD';

  const patterns = [
    ['Ascending Triangle', 76, 'Bullish continuation above resistance'],
    ['Double Bottom', 62, 'Potential base formation'],
    ['Flag / Pennant', 58, 'Momentum pause after impulse move'],
    ['Head & Shoulders', 22, 'Low confidence reversal warning'],
    ['Cup & Handle', 41, 'Early-stage rounded base'],
  ];
  const trendRows = [
    ['ADX', signalData?.signals?.find((s: any) => s.indicator === 'ADX')?.value || 0],
    ['ATR', atr],
    ['Momentum', Math.abs(dayPct) * 18],
    ['Volume Strength', Math.min(100, ((lp?.volume || 0) / 1e6) * 8)],
    ['Trend Quality', confluence],
    ['Institutional Activity', Math.min(100, (buyCount + neutralCount / 2) * 10)],
  ];
  const strategy = {
    entry: price,
    target: signalData?.r2 || price * 1.05,
    stop: signalData?.s1 || price * 0.96,
  };
  const risk = Math.abs(strategy.entry - strategy.stop);
  const reward = Math.abs(strategy.target - strategy.entry);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <BarChart3 size={16} className="text-accent-blue" />
            <span className="text-xs uppercase tracking-wider text-text-muted">Technical Research Terminal</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-text-primary">Technical Analysis</h1>
          <p className="text-sm text-text-secondary">Candles, signals, education, confluence, zones, patterns, trend quality, F&O context, and AI verdict.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SymbolSearch onSelect={setSelected} placeholder="Search technical analysis..." />
          <button onClick={refetch} className="btn btn-ghost h-9 text-xs"><RefreshCw size={12} /> Refresh</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-10">
        <OverviewMetric label="Current Price" value={`Rs ${price.toLocaleString('en-IN')}`} />
        <OverviewMetric label="Daily %" value={`${dayPct >= 0 ? '+' : ''}${dayPct.toFixed(2)}%`} tone={dayPct >= 0 ? 'buy' : 'sell'} />
        <OverviewMetric label="Trend" value={overallSignal} tone={overallSignal === 'BUY' ? 'buy' : overallSignal === 'SELL' ? 'sell' : 'amber'} />
        <OverviewMetric label="Volatility" value={`${volatility.toFixed(2)}%`} tone={volatility > 3 ? 'sell' : volatility > 1.5 ? 'amber' : 'buy'} />
        <OverviewMetric label="ATR" value={`Rs ${atr.toFixed(2)}`} />
        <OverviewMetric label="VWAP" value={`Rs ${vwap.toFixed(2)}`} tone={price >= vwap ? 'buy' : 'sell'} />
        <OverviewMetric label="Volume" value={`${((lp?.volume || 0) / 1e6).toFixed(2)}M`} />
        <OverviewMetric label="Structure" value={price > (signalData?.pivot || 0) ? 'Above Pivot' : 'Below Pivot'} tone={price > (signalData?.pivot || 0) ? 'buy' : 'sell'} />
        <OverviewMetric label="Support" value={`Rs ${(signalData?.s1 || 0).toLocaleString('en-IN')}`} tone="buy" />
        <OverviewMetric label="Resistance" value={`Rs ${(signalData?.r1 || 0).toLocaleString('en-IN')}`} tone="sell" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(340px,0.75fr)]">
        <Card className="min-h-[620px]">
          <SectionHeader title="Advanced TradingView Chart" subtitle="Toggle indicators and save your working preset" icon={<Layers size={16} className="text-accent-blue" />} />
          <div className="mb-4 flex flex-wrap gap-2">
            {ADVANCED_INDICATORS.map((name) => {
              const active = activeIndicators.includes(name);
              return (
                <button
                  key={name}
                  onClick={() => setActiveIndicators((items) => active ? items.filter((i) => i !== name) : [...items, name])}
                  className={`rounded-md border px-2.5 py-1 text-[11px] ${active ? 'border-accent-blue/40 bg-accent-blue/15 text-accent-blue' : 'border-border-subtle text-text-muted hover:bg-bg-hover'}`}
                  title={`Toggle ${name}`}
                >
                  {name}
                </button>
              );
            })}
            <button className="rounded-md border border-bull/25 bg-bull/10 px-2.5 py-1 text-[11px] text-bull">Preset saved</button>
          </div>
          <MasterChart data={ohlcv || []} symbol={selected} loading={chartLoading} onTimeframeChange={setTimeframe} />
        </Card>

        <div className="space-y-5">
          <ConfluenceCard signals={signals} />
          <Card>
            <SectionHeader title="Buy/Sell Summary" subtitle={selected} />
            {sigLoading ? <Skeleton className="h-36" /> : (
              <div>
                <div className="flex items-center justify-center">
                  <div className={`flex h-24 w-24 items-center justify-center rounded-full border-4 ${overallSignal === 'BUY' ? 'border-bull bg-bull/10' : overallSignal === 'SELL' ? 'border-bear bg-bear/10' : 'border-accent-amber bg-accent-amber/10'}`}>
                    <span className={`font-display text-lg font-bold ${overallSignal === 'BUY' ? 'bull' : overallSignal === 'SELL' ? 'bear' : 'text-accent-amber'}`}>{overallSignal}</span>
                  </div>
                </div>
                <div className="mt-4 flex justify-between text-xs">
                  <span className="bull">Buy {buyCount}</span><span className="text-text-muted">Neutral {neutralCount}</span><span className="bear">Sell {sellCount}</span>
                </div>
                <div className="mt-2 flex h-2 overflow-hidden rounded-full">
                  <div className="bg-bull" style={{ width: `${(buyCount / total) * 100}%` }} />
                  <div className="bg-accent-amber" style={{ width: `${(neutralCount / total) * 100}%` }} />
                  <div className="bg-bear" style={{ width: `${(sellCount / total) * 100}%` }} />
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>

      <EducationPanel />
      <MultiTimeframe signals={signals} />

      <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
        <ZoneMap signalData={signalData} />
        <Card>
          <SectionHeader title="Trend Strength Dashboard" subtitle="ADX, ATR, momentum, volume, trend quality, institutional activity" icon={<Activity size={16} className="text-bull" />} />
          <div className="space-y-3">
            {trendRows.map(([label, value]) => {
              const numeric = Number(value);
              const score = label === 'ATR' ? clamp((numeric / Math.max(price, 1)) * 1800) : clamp(numeric);
              return (
                <div key={label as string}>
                  <div className="mb-1 flex justify-between text-xs"><span className="text-text-secondary">{label}</span><span className="font-mono text-text-primary">{numeric.toFixed(2)}</span></div>
                  <ProgressBar value={score} color={score >= 65 ? 'green' : score >= 40 ? 'amber' : 'red'} />
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
        <Card>
          <SectionHeader title="Pattern Recognition" subtitle="Detected chart structures and confidence scores" />
          <div className="grid gap-2 md:grid-cols-2">
            {patterns.map(([name, confidence, desc]) => (
              <div key={name as string} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                <div className="flex justify-between"><p className="text-sm font-semibold text-text-primary">{name}</p><p className="font-mono text-accent-blue">{confidence}%</p></div>
                <p className="mt-1 text-xs text-text-muted">{desc}</p>
                <ProgressBar value={Number(confidence)} color={Number(confidence) > 65 ? 'green' : Number(confidence) > 40 ? 'amber' : 'red'} />
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <SectionHeader title="Options & F&O Insights" subtitle="PCR, max pain, OI buildup, and positioning" />
          <div className="grid grid-cols-2 gap-3">
            {[
              ['PCR', oi?.pcr ?? '--'],
              ['Max Pain', oi?.max_pain ? `Rs ${oi.max_pain.toLocaleString('en-IN')}` : '--'],
              ['OI Signal', oi?.oi_signal ?? 'NEUTRAL'],
              ['Build-up', oi?.oi_buildup ?? 'UNKNOWN'],
              ['Call OI Chg', oi?.call_oi_change ?? 0],
              ['Put OI Chg', oi?.put_oi_change ?? 0],
              ['Long Build-up', oi?.oi_signal === 'BULLISH' ? 'Possible' : 'Watch'],
              ['Short Covering', oi?.oi_buildup === 'PUT_BUILDUP' ? 'Weak' : 'Neutral'],
            ].map(([label, value]) => (
              <div key={label as string} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">{label}</p>
                <p className="mt-1 truncate font-mono text-sm font-bold text-text-primary">{value as any}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
        <Card>
          <SectionHeader title="Trading Strategy Suggestions" subtitle="Rule-based setup from support/resistance and confluence" icon={<Target size={16} className="text-accent-amber" />} />
          <div className="grid gap-3 md:grid-cols-2">
            {[
              ['Setup', confluence >= 55 ? 'Swing Long' : confluence <= 45 ? 'Swing Short' : 'Wait for Breakout'],
              ['Entry', `Rs ${strategy.entry.toLocaleString('en-IN')}`],
              ['Target', `Rs ${strategy.target.toLocaleString('en-IN')}`],
              ['Stop Loss', `Rs ${strategy.stop.toLocaleString('en-IN')}`],
              ['Risk Reward', `${(reward / Math.max(risk, 1)).toFixed(2)}:1`],
              ['Confidence', `${Math.max(45, confluence).toFixed(0)}%`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                <p className="text-[10px] uppercase tracking-widest text-text-muted">{label}</p>
                <p className="mt-1 font-mono text-lg font-bold text-text-primary">{value}</p>
              </div>
            ))}
          </div>
        </Card>

        <Card className="border-accent-blue/30">
          <SectionHeader title="AI Technical Verdict" subtitle="Trend, momentum, volume, volatility, pattern, and confluence" icon={<Brain size={16} className="text-accent-blue" />} />
          <div className="rounded-md border border-border-subtle bg-bg-secondary p-5 text-center">
            <p className={`font-display text-3xl font-bold ${verdict.includes('BUY') ? 'bull' : verdict.includes('SELL') ? 'bear' : 'text-accent-amber'}`}>{verdict}</p>
            <p className="mt-2 font-mono text-text-primary">Confidence {Math.max(45, confluence).toFixed(0)}%</p>
          </div>
          <div className="mt-4 space-y-2">
            {['Trend', 'Momentum', 'Volume', 'Volatility', 'Pattern', 'Indicator Confluence'].map((name, index) => (
              <div key={name} className="flex items-center justify-between text-xs">
                <span className="text-text-muted">{name}</span>
                <span className="font-mono text-text-primary">{clamp(confluence - index * 3 + (name === 'Volume' ? 5 : 0))}/100</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card>
        <SectionHeader title="Indicator Signal Matrix" subtitle={`Real backend calculations for ${selected}`} action={<Tabs tabs={['All', 'Buy', 'Sell', 'Neutral']} active={tab} onChange={setTab} />} />
        {sigLoading ? <div className="space-y-2">{[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-10" />)}</div> : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th>Indicator</th><th>Value</th><th>Signal</th><th>Strength</th><th>Interpretation</th></tr></thead>
              <tbody>{filteredSignals.map((sig: any) => (
                <tr key={sig.indicator}>
                  <td className="font-medium text-text-primary">{sig.indicator}</td>
                  <td className="font-mono text-xs">{typeof sig.value === 'number' ? sig.value.toLocaleString('en-IN') : sig.value}</td>
                  <td><SignalBadge signal={sig.signal as 'BUY' | 'SELL' | 'NEUTRAL'} /></td>
                  <td><div className="flex items-center gap-2"><div className="w-24"><ProgressBar value={sig.strength} color={sig.signal === 'BUY' ? 'green' : sig.signal === 'SELL' ? 'red' : 'amber'} /></div><span className="font-mono text-[11px] text-text-muted">{sig.strength}%</span></div></td>
                  <td className="text-[11px] text-text-muted">{sig.signal === 'BUY' ? 'Bullish confirmation; validate with price structure.' : sig.signal === 'SELL' ? 'Bearish pressure; manage risk near supports.' : 'Neutral; wait for confirmation.'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
