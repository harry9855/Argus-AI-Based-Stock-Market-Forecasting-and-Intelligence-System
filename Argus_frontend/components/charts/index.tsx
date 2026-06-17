'use client';

import { useState, useMemo, useEffect } from 'react';
import {
  AreaChart, Area, BarChart, Bar, LineChart,
  XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, Cell, ComposedChart, Line, Label
} from 'recharts';
import type { OHLCV } from '@/types';
import { Tabs } from '@/components/ui';
import { useAppStore } from '@/lib/store';

// ─── Custom Tooltip ───────────────────────────────────────────────────────────

function PriceTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload as OHLCV;
  return (
    <div className="card p-3 shadow-card text-xs font-mono border-border-accent" style={{ minWidth: 160 }}>
      <p className="text-text-secondary mb-2 font-sans font-medium">{label}</p>
      {d?.open !== undefined ? (
        <>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            <span className="text-text-muted">O</span><span className="text-text-primary">₹{d.open.toLocaleString('en-IN')}</span>
            <span className="text-text-muted">H</span><span className="bull">₹{d.high.toLocaleString('en-IN')}</span>
            <span className="text-text-muted">L</span><span className="bear">₹{d.low.toLocaleString('en-IN')}</span>
            <span className="text-text-muted">C</span><span className={d.close >= d.open ? 'bull' : 'bear'}>₹{d.close.toLocaleString('en-IN')}</span>
          </div>
          <div className="mt-2 pt-2 border-t border-border-subtle flex justify-between">
            <span className="text-text-muted">Vol</span>
            <span className="text-text-secondary">{(d.volume / 1e6).toFixed(2)}M</span>
          </div>
        </>
      ) : (
        <p className="text-text-primary">₹{payload[0]?.value?.toLocaleString('en-IN')}</p>
      )}
    </div>
  );
}

// ─── Custom Candlestick Bar ───────────────────────────────────────────────────

function CandleBar(props: any) {
  const { x, y, width, height, payload } = props;
  if (!payload) return null;
  const { open, close, high, low } = payload;
  const bull = close >= open;
  const color = bull ? '#10b981' : '#ef4444';
  const fillColor = bull ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.12)';

  const bodyY = Math.min(open, close);
  const bodyH = Math.abs(close - open) || 1;
  const scale = height / (Math.max(high, open, close) - Math.min(low, open, close) || 1);

  const bodyTop = y + (high - Math.max(open, close)) * scale;
  const bodyHeight = bodyH * scale;
  const wickTop = y;
  const wickBottom = y + height;
  const bodyBottom = bodyTop + bodyHeight;
  const midX = x + width / 2;

  return (
    <g>
      {/* Upper wick */}
      <line x1={midX} y1={wickTop} x2={midX} y2={bodyTop} stroke={color} strokeWidth={1} />
      {/* Lower wick */}
      <line x1={midX} y1={bodyBottom} x2={midX} y2={wickBottom} stroke={color} strokeWidth={1} />
      {/* Body */}
      <rect x={x + 1} y={bodyTop} width={Math.max(width - 2, 1)} height={Math.max(bodyHeight, 1)}
        fill={fillColor} stroke={color} strokeWidth={1} rx={1} />
    </g>
  );
}

// ─── Candlestick Chart ────────────────────────────────────────────────────────

export function CandlestickChart({ data, height = 320 }: { data: OHLCV[]; height?: number }) {
  const chartData = useMemo(() => data.map(d => ({
    ...d,
    range: [d.low, d.high],
    body: [Math.min(d.open, d.close), Math.max(d.open, d.close)],
  })), [data]);

  const priceMin = useMemo(() => Math.min(...data.map(d => d.low)) * 0.997, [data]);
  const priceMax = useMemo(() => Math.max(...data.map(d => d.high)) * 1.003, [data]);

  if (!data.length) return <div className="skeleton" style={{ height }} />;

  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={chartData} margin={{ top: 4, right: 12, bottom: 18, left: 0 }}>
        <CartesianGrid strokeDasharray="2 4" stroke="rgba(255,255,255,0.04)" vertical={false} />
        <XAxis
          dataKey="date"
          tick={{ fill: '#4a5568', fontSize: 10, fontFamily: 'JetBrains Mono' }}
          axisLine={false} tickLine={false}
          interval="preserveStartEnd"
        ><Label value="Trading date" position="insideBottom" offset={-2} /></XAxis>
        <YAxis
          domain={[priceMin, priceMax]}
          tick={{ fill: '#4a5568', fontSize: 10, fontFamily: 'JetBrains Mono' }}
          axisLine={false} tickLine={false}
          tickFormatter={(v) => `₹${v.toLocaleString('en-IN')}`}
          width={70}
          orientation="right"
        ><Label value="Price (INR)" angle={-90} position="insideRight" offset={8} /></YAxis>
        <Tooltip content={<PriceTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.08)', strokeWidth: 1 }} />
        <Bar dataKey="range" shape={<CandleBar />} isAnimationActive={false}>
          {chartData.map((entry, i) => (
            <Cell key={i} fill={entry.close >= entry.open ? '#10b981' : '#ef4444'} />
          ))}
        </Bar>
      </ComposedChart>
    </ResponsiveContainer>
  );
}

// ─── Area Chart ───────────────────────────────────────────────────────────────

export function PriceAreaChart({
  data,
  height = 280,
  dataKey = 'close',
  color = '#3b82f6',
}: {
  data: OHLCV[];
  height?: number;
  dataKey?: string;
  color?: string;
}) {
  if (!data.length) return <div className="skeleton" style={{ height }} />;

  const gradId = `grad-${color.replace('#', '')}`;
  const isUp = data.length > 1 && data[data.length - 1].close >= data[0].close;
  const finalColor = isUp ? '#10b981' : '#ef4444';

  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 4, right: 12, bottom: 18, left: 0 }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={finalColor} stopOpacity={0.2} />
            <stop offset="100%" stopColor={finalColor} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="2 4" stroke="rgba(255,255,255,0.04)" vertical={false} />
        <XAxis
          dataKey="date"
          tick={{ fill: '#4a5568', fontSize: 10, fontFamily: 'JetBrains Mono' }}
          axisLine={false} tickLine={false}
          interval="preserveStartEnd"
        ><Label value="Trading date" position="insideBottom" offset={-2} /></XAxis>
        <YAxis
          tick={{ fill: '#4a5568', fontSize: 10, fontFamily: 'JetBrains Mono' }}
          axisLine={false} tickLine={false}
          tickFormatter={(v) => `₹${v.toLocaleString('en-IN')}`}
          width={70}
          orientation="right"
        ><Label value="Price (INR)" angle={-90} position="insideRight" offset={8} /></YAxis>
        <Tooltip content={<PriceTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.08)', strokeWidth: 1 }} />
        <Area
          type="monotone"
          dataKey={dataKey}
          stroke={finalColor}
          strokeWidth={2}
          fill={`url(#${gradId})`}
          dot={false}
          isAnimationActive={true}
          animationDuration={600}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

// ─── Volume Chart ─────────────────────────────────────────────────────────────

export function VolumeChart({ data, height = 100 }: { data: OHLCV[]; height?: number }) {
  if (!data.length) return <div className="skeleton" style={{ height }} />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 0, right: 12, bottom: 0, left: 0 }}>
        <XAxis dataKey="date" hide />
        <YAxis tick={{ fill: '#4a5568', fontSize: 9 }} axisLine={false} tickLine={false}
          tickFormatter={(v) => `${(v / 1e6).toFixed(1)}M`} width={45}>
          <Label value="Volume" angle={-90} position="insideLeft" offset={10} />
        </YAxis>
        <Tooltip
          cursor={{ fill: 'rgba(255,255,255,0.03)' }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0]?.payload as OHLCV;
            return (
              <div className="card p-2 text-xs font-mono">
                <p className="text-text-muted">Vol: {(d.volume / 1e6).toFixed(2)}M</p>
              </div>
            );
          }}
        />
        <Bar dataKey="volume" radius={[2, 2, 0, 0]} maxBarSize={8}>
          {data.map((d, i) => (
            <Cell key={i} fill={d.close >= d.open ? 'rgba(16,185,129,0.5)' : 'rgba(239,68,68,0.45)'} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function PriceLineChart({ data, height = 280 }: { data: OHLCV[]; height?: number }) {
  if (!data.length) return <div className="skeleton" style={{ height }} />;
  const isUp = data.length > 1 && data[data.length - 1].close >= data[0].close;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 4, right: 12, bottom: 18, left: 0 }}>
        <CartesianGrid strokeDasharray="2 4" stroke="rgba(255,255,255,0.04)" vertical={false} />
        <XAxis
          dataKey="date"
          tick={{ fill: '#4a5568', fontSize: 10, fontFamily: 'JetBrains Mono' }}
          axisLine={false}
          tickLine={false}
          interval="preserveStartEnd"
        />
        <YAxis
          tick={{ fill: '#4a5568', fontSize: 10, fontFamily: 'JetBrains Mono' }}
          axisLine={false}
          tickLine={false}
          tickFormatter={(v) => `Rs ${v.toLocaleString('en-IN')}`}
          width={70}
          orientation="right"
        />
        <Tooltip content={<PriceTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.16)', strokeWidth: 1 }} />
        <Line type="monotone" dataKey="close" stroke={isUp ? '#10b981' : '#ef4444'} strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

// ─── Master Chart Panel (candlestick + area toggle + timeframes) ──────────────

const TIMEFRAMES = ['1D', '1W', '1M', '3M', '6M', '1Y', '5Y'];

export function MasterChart({
  data,
  symbol,
  loading = false,
  onTimeframeChange,
}: {
  data: OHLCV[];
  symbol: string;
  loading?: boolean;
  onTimeframeChange?: (tf: string) => void;
}) {
  const chartTypePref = useAppStore((state) => state.chartType);
  const setChartTypePref = useAppStore((state) => state.setChartType);
  const timeframePref = useAppStore((state) => state.timeframe);
  const setTimeframePref = useAppStore((state) => state.setTimeframe);
  const [mounted, setMounted] = useState(false);
  const chartType = chartTypePref === 'candlestick' ? 'candle' : chartTypePref === 'line' ? 'line' : 'area';
  const timeframe = timeframePref;

  useEffect(() => { setMounted(true); }, []);

  const last  = data[data.length - 1];
  const first = data[0];
  const change    = last && first ? last.close - first.close : 0;
  const changePct = first ? (change / first.close) * 100 : 0;
  const isUp      = change >= 0;

  const handleTF = (tf: string) => {
    setTimeframePref(tf as any);
    onTimeframeChange?.(tf);
  };

  return (
    <div>
      {/* Chart controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-baseline gap-3">
          <span className="font-display font-semibold text-text-primary">{symbol}</span>
          {last && (
            <>
              <span className="font-mono text-xl font-semibold text-text-primary">₹{last.close.toLocaleString('en-IN')}</span>
              <span className={`text-sm font-medium ${isUp ? 'bull' : 'bear'}`}>
                {isUp ? '+' : ''}{change.toFixed(2)} ({changePct.toFixed(2)}%)
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Type toggle */}
          <Tabs
            tabs={['Candle', 'Area', 'Line']}
            active={chartType === 'candle' ? 'Candle' : chartType === 'area' ? 'Area' : 'Line'}
            onChange={(t) => setChartTypePref(t === 'Candle' ? 'candlestick' : t === 'Area' ? 'area' : 'line')}
          />
          {/* Timeframe */}
          <div className="flex gap-0.5 p-0.5 bg-bg-secondary rounded-lg border border-border-subtle">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                onClick={() => handleTF(tf)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-all ${
                  timeframe === tf ? 'bg-accent-blue/15 text-accent-blue' : 'text-text-muted hover:text-text-primary'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Chart */}
      {loading ? (
        <div className="skeleton" style={{ height: 320 }} />
      ) : chartType === 'candle' ? (
        <CandlestickChart data={data} height={320} />
      ) : chartType === 'area' ? (
        <PriceAreaChart data={data} height={320} />
      ) : (
        <PriceLineChart data={data} height={320} />
      )}

      {/* Volume */}
      {!loading && <div className="mt-1"><VolumeChart data={data} height={80} /></div>}
    </div>
  );
}

// ─── Mini sparkline ───────────────────────────────────────────────────────────

export function Sparkline({ data, color = '#3b82f6', height = 36 }: {
  data: number[]; color?: string; height?: number;
}) {
  const chartData = data.map((v, i) => ({ v, i }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={chartData} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
        <defs>
          <linearGradient id={`spark-${color.replace('#','')}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.3} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area type="monotone" dataKey="v" stroke={color} strokeWidth={1.5}
          fill={`url(#spark-${color.replace('#','')})`} dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
