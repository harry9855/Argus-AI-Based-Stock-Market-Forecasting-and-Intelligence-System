'use client';

import { useMemo, useState } from 'react';
import {
  ArrowDown, ArrowUp, GripVertical, Minus, Plus, RefreshCw,
  Trash2, TrendingDown, TrendingUp,
} from 'lucide-react';
import { Card, ProgressBar, SectionHeader, Skeleton, Badge } from '@/components/ui';
import { Sparkline } from '@/components/charts';
import { useWatchlistMutations } from '@/lib/hooks';
import { globalMarkets } from '@/lib/mockData';
import type { AIInsight, MarketIndex, SectorPerformance, SentimentData, Stock } from '@/types';

export function MarketOverviewCards({
  indices,
  loading,
}: {
  indices?: MarketIndex[] | null;
  loading?: boolean;
}) {
  const indiaVix: MarketIndex = {
    name: 'INDIA VIX',
    value: 14.82,
    change: -0.38,
    changePercent: -2.5,
    high: 15.4,
    low: 14.3,
  };
  const cards = [...(indices || []), indiaVix].slice(0, 4);

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32" />)}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((item, idx) => {
        const up = item.changePercent >= 0;
        const spark = Array.from({ length: 18 }).map((_, i) => item.value * (1 + Math.sin(i + idx) * 0.001 + item.changePercent / 10000));
        return (
          <Card key={item.name} className="min-h-32 p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-text-muted">{item.name}</p>
                <p className="mt-2 font-mono text-2xl font-bold text-text-primary">
                  {item.value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <span className={`font-mono text-sm font-semibold ${up ? 'bull' : 'bear'}`}>
                    {up ? '+' : ''}{item.changePercent.toFixed(2)}%
                  </span>
                  <span className={`font-mono text-xs ${up ? 'bull' : 'bear'}`}>
                    {up ? '+' : ''}{item.change.toFixed(2)}
                  </span>
                </div>
              </div>
              <span className={`rounded-md border px-2 py-1 text-xs ${up ? 'badge-buy' : 'badge-sell'}`}>
                {up ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
              </span>
            </div>
            <div className="mt-3 h-9">
              <Sparkline data={spark} color={up ? '#10B981' : '#EF4444'} height={36} />
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export function WatchlistWidget({
  stocks,
  livePrices,
  selected,
  onSelect,
  onAdd,
  onRefresh,
}: {
  stocks: Stock[];
  livePrices: Record<string, { price: number; change: number; changePercent: number; volume: number }>;
  selected: string;
  onSelect: (symbol: string) => void;
  onAdd: () => void;
  onRefresh: () => void;
}) {
  const [ordered, setOrdered] = useState<string[]>([]);
  const { remove } = useWatchlistMutations(onRefresh);
  const list = useMemo(() => {
    const order = ordered.length ? ordered : stocks.map((s) => s.symbol);
    return [...stocks].sort((a, b) => order.indexOf(a.symbol) - order.indexOf(b.symbol));
  }, [stocks, ordered]);

  const move = (symbol: string, dir: -1 | 1) => {
    const order = ordered.length ? [...ordered] : stocks.map((s) => s.symbol);
    const index = order.indexOf(symbol);
    const nextIndex = index + dir;
    if (nextIndex < 0 || nextIndex >= order.length) return;
    [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
    setOrdered(order);
  };

  return (
    <Card className="h-full p-4">
      <SectionHeader
        title="Watchlist"
        subtitle="Live updates"
        action={
          <div className="flex gap-1">
            <button onClick={onRefresh} className="btn btn-ghost h-7 w-7 p-0" title="Refresh">
              <RefreshCw size={12} />
            </button>
            <button onClick={onAdd} className="btn btn-primary h-7 w-7 p-0" title="Add stock">
              <Plus size={12} />
            </button>
          </div>
        }
      />
      <div className="max-h-[430px] space-y-1 overflow-y-auto pr-1">
        {list.length === 0 && <p className="py-10 text-center text-xs text-text-muted">Add stocks to build a live watchlist.</p>}
        {list.map((stock) => {
          const live = livePrices[stock.symbol];
          const price = live?.price ?? stock.price;
          const pct = live?.changePercent ?? stock.changePercent;
          const vol = live?.volume ?? stock.volume;
          const up = pct >= 0;
          return (
            <div
              key={stock.symbol}
              className={`group grid grid-cols-[auto_1fr_auto_auto] items-center gap-2 rounded-md border px-2 py-2 transition-colors ${
                selected === stock.symbol ? 'border-accent-blue/35 bg-accent-blue/10' : 'border-transparent hover:border-border-subtle hover:bg-bg-hover'
              }`}
            >
              <GripVertical size={13} className="text-text-muted" />
              <button onClick={() => onSelect(stock.symbol)} className="min-w-0 text-left">
                <p className="text-xs font-bold text-text-primary">{stock.symbol}</p>
                <p className="truncate text-[10px] text-text-muted">{stock.name}</p>
              </button>
              <button onClick={() => onSelect(stock.symbol)} className="text-right">
                <p className="font-mono text-xs text-text-primary">Rs {price.toLocaleString('en-IN')}</p>
                <p className={`font-mono text-[11px] ${up ? 'bull' : 'bear'}`}>{up ? '+' : ''}{pct.toFixed(2)}%</p>
                <p className="font-mono text-[9px] text-text-muted">{(vol / 1e6).toFixed(1)}M</p>
              </button>
              <div className="flex flex-col gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                <button onClick={() => move(stock.symbol, -1)} className="text-text-muted hover:text-text-primary"><ArrowUp size={11} /></button>
                <button onClick={() => move(stock.symbol, 1)} className="text-text-muted hover:text-text-primary"><ArrowDown size={11} /></button>
                <button onClick={() => remove(stock.symbol)} className="text-text-muted hover:text-bear"><Trash2 size={11} /></button>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function SentimentAndInsights({
  sentiment,
  insights,
}: {
  sentiment?: SentimentData | null;
  insights?: AIInsight[] | null;
}) {
  const score = sentiment?.overall ?? 50;
  const color = score > 60 ? 'green' : score < 40 ? 'red' : 'amber';
  const commentary = [
    'Banking remains weak while Realty leads gains.',
    'Momentum is weakening despite positive breadth.',
    'Options positioning is neutral; watch PCR for directional confirmation.',
  ];

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Card className="min-h-64">
        <SectionHeader title="Fear & Greed Index" subtitle="Composite market sentiment" />
        <div className="grid gap-5 md:grid-cols-[180px_1fr]">
          <div className="flex flex-col items-center justify-center rounded-md border border-border-subtle bg-bg-secondary p-4">
            <p className="font-mono text-5xl font-bold text-text-primary">{score}</p>
            <Badge variant={color === 'green' ? 'buy' : color === 'red' ? 'sell' : 'amber'}>{sentiment?.label || 'Neutral'}</Badge>
          </div>
          <div className="space-y-3">
            {[
              ['News', sentiment?.news ?? 50],
              ['Social', sentiment?.social ?? 50],
              ['PCR', sentiment?.options ?? 50],
              ['Momentum', sentiment?.momentum ?? 50],
            ].map(([label, value]) => (
              <div key={label as string}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-text-muted">{label}</span>
                  <span className="font-mono text-text-secondary">{value}</span>
                </div>
                <ProgressBar value={value as number} color={color as 'green' | 'red' | 'amber'} />
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Card className="min-h-64">
        <SectionHeader title="AI Market Commentary" subtitle="Live intelligence feed" />
        <div className="space-y-3">
          {commentary.map((item, idx) => (
            <div key={item} className="rounded-md border border-border-subtle bg-bg-secondary p-3 text-sm text-text-secondary">
              <p className="text-text-primary">{item}</p>
              <p className="mt-1 text-[10px] uppercase tracking-widest text-text-muted">Signal {idx + 1}</p>
            </div>
          ))}
          {insights?.slice(0, 2).map((insight) => (
            <div key={insight.id} className="rounded-md border border-accent-blue/20 bg-accent-blue/10 p-3 text-sm">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-text-primary">{insight.title}</p>
                <span className="font-mono text-xs text-accent-blue">{insight.confidence}%</span>
              </div>
              <p className="mt-1 text-xs text-text-secondary">{insight.body}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function SectorHeatmap({
  sectors,
  onSectorClick,
}: {
  sectors?: SectorPerformance[] | null;
  onSectorClick: (sector: SectorPerformance) => void;
}) {
  const target = ['IT', 'Banking', 'Auto', 'Pharma', 'Energy', 'FMCG', 'Infra', 'Metals', 'Media', 'Realty'];
  const items = target.map((name) => sectors?.find((s) => s.name === name)).filter(Boolean) as SectorPerformance[];
  return (
    <Card>
      <SectionHeader title="Sector Heatmap" subtitle="Click any sector for drill-down" />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {items.map((sector) => {
          const pct = sector.changePercent;
          const strength = Math.min(Math.abs(pct) / 4, 1);
          const bg = pct >= 0
            ? `rgba(16,185,129,${0.12 + strength * 0.42})`
            : `rgba(239,68,68,${0.12 + strength * 0.42})`;
          return (
            <button
              key={sector.name}
              onClick={() => onSectorClick(sector)}
              className="min-h-24 rounded-md border border-border-subtle p-3 text-left transition-transform hover:-translate-y-0.5 hover:border-border-accent"
              style={{ background: bg }}
            >
              <p className="text-sm font-bold text-white">{sector.name}</p>
              <p className="mt-2 font-mono text-2xl font-bold text-white">{pct >= 0 ? '+' : ''}{pct.toFixed(2)}%</p>
              <p className="mt-1 text-[11px] text-white/70">{sector.stocks} stocks</p>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

export function MoversCard({
  title,
  rows,
  variant,
}: {
  title: string;
  rows: Stock[];
  variant: 'up' | 'down' | 'active';
}) {
  const Icon = variant === 'down' ? TrendingDown : variant === 'up' ? TrendingUp : Minus;
  return (
    <Card className="min-h-[390px]">
      <SectionHeader title={title} action={<Icon size={14} className={variant === 'down' ? 'bear' : 'bull'} />} />
      <div className="space-y-1">
        {rows.slice(0, 10).map((stock) => {
          const up = stock.changePercent >= 0;
          return (
            <div key={`${title}-${stock.symbol}`} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-3 rounded-md px-2 py-2 hover:bg-bg-hover">
              <span>
                <span className="block text-xs font-bold text-text-primary">{stock.symbol}</span>
                <span className="block text-[10px] text-text-muted">{stock.sector || 'NSE'}</span>
              </span>
              <span className="font-mono text-xs text-text-primary">Rs {stock.price.toLocaleString('en-IN')}</span>
              <span className={`font-mono text-xs ${up ? 'bull' : 'bear'}`}>{up ? '+' : ''}{stock.changePercent.toFixed(2)}%</span>
              <span className="font-mono text-[10px] text-text-muted">{(stock.volume / 1e6).toFixed(1)}M</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function WatchlistNews({ symbols }: { symbols: string[] }) {
  const news = symbols.slice(0, 8).map((symbol, index) => ({
    symbol,
    headline: `${symbol} sees fresh institutional activity during today's session`,
    source: index % 2 ? 'Moneycontrol' : 'ET Markets',
    time: `${12 + index}m ago`,
    sentiment: index % 3 === 0 ? 'Positive' : index % 3 === 1 ? 'Neutral' : 'Negative',
    url: '#',
  }));
  return (
    <Card>
      <SectionHeader title="Watchlist News" subtitle="Latest headlines for your tracked symbols" />
      <div className="space-y-1">
        {news.length === 0 && <p className="py-8 text-center text-xs text-text-muted">Add stocks to get watchlist-specific news.</p>}
        {news.map((item) => (
          <a key={`${item.symbol}-${item.time}`} href={item.url} className="grid grid-cols-[1fr_auto] gap-3 rounded-md border border-transparent px-3 py-2.5 hover:border-border-subtle hover:bg-bg-hover">
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-text-primary">{item.headline}</span>
              <span className="text-[11px] text-text-muted">{item.source} · {item.time} · {item.symbol}</span>
            </span>
            <Badge variant={item.sentiment === 'Positive' ? 'buy' : item.sentiment === 'Negative' ? 'sell' : 'neutral'}>
              {item.sentiment}
            </Badge>
          </a>
        ))}
      </div>
    </Card>
  );
}

export function GlobalMarketsGrid() {
  const extras = [
    { name: 'S&P 500', value: '5,304', change: 0.41, type: 'index' },
    { name: 'FTSE', value: '8,317', change: -0.18, type: 'index' },
    { name: 'Nikkei', value: '38,920', change: 0.66, type: 'index' },
    { name: 'Hang Seng', value: '18,760', change: -0.72, type: 'index' },
  ];
  const rows = [...globalMarkets, ...extras];
  return (
    <Card>
      <SectionHeader title="Global Markets" subtitle="Cross-asset pulse" />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {rows.map((row) => (
          <div key={row.name} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-text-muted">{row.name}</p>
            <p className="mt-1 font-mono text-sm font-semibold text-text-primary">{row.value}</p>
            <p className={`mt-1 font-mono text-xs ${row.change >= 0 ? 'bull' : 'bear'}`}>
              {row.change >= 0 ? '+' : ''}{row.change.toFixed(2)}%
            </p>
          </div>
        ))}
      </div>
    </Card>
  );
}
