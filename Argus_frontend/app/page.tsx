'use client';

import { useEffect, useMemo, useState } from 'react';
import { Activity, Plus, X } from 'lucide-react';
import { Card, SectionHeader } from '@/components/ui';
import { MasterChart } from '@/components/charts';
import {
  GlobalMarketsGrid,
  MarketOverviewCards,
  MoversCard,
  SectorHeatmap,
  SentimentAndInsights,
  WatchlistNews,
  WatchlistWidget,
} from '@/components/market/MarketWidgets';
import { NewsWidget } from '@/components/news/NewsWidget';
import { useIndices, useInsights, useLivePrices, useOHLCV, useSearch, useSectors, useSentiment, useWatchlist, useWatchlistMutations } from '@/lib/hooks';
import type { SectorPerformance, Stock } from '@/types';

function isIndex(symbol: string) {
  return symbol.startsWith('^');
}

function withLive(stock: Stock, live?: { price: number; change: number; changePercent: number; volume: number }): Stock {
  if (!live) return stock;
  return {
    ...stock,
    price: live.price,
    change: live.change,
    changePercent: live.changePercent,
    volume: live.volume,
  };
}

export default function MarketCommandCenter() {
  const [selectedSymbol, setSelectedSymbol] = useState('RELIANCE');
  const [timeframe, setTimeframe] = useState('3M');
  const [showAddPanel, setShowAddPanel] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [sectorDrilldown, setSectorDrilldown] = useState<SectorPerformance | null>(null);

  const { data: indices, loading: indicesLoading } = useIndices();
  const { data: watchlist, loading: watchLoading, refetch: refetchWatchlist } = useWatchlist();
  const { data: ohlcv, loading: chartLoading, error: chartError } = useOHLCV(selectedSymbol, timeframe);
  const { data: sentiment } = useSentiment();
  const { data: insights } = useInsights();
  const { data: sectors } = useSectors();
  const { results: addResults, loading: addSearching } = useSearch(addQuery);
  const { add, loading: mutating, error: addError } = useWatchlistMutations(refetchWatchlist);

  const stockWatchlist = useMemo(() => watchlist?.filter((stock) => !isIndex(stock.symbol)) || [], [watchlist]);
  const livePrices = useLivePrices(stockWatchlist.map((stock) => stock.symbol));
  const liveStocks = useMemo(
    () => stockWatchlist.map((stock) => withLive(stock, livePrices[stock.symbol])),
    [stockWatchlist, livePrices],
  );

  useEffect(() => {
    const first = liveStocks[0];
    if (first && !liveStocks.some((stock) => stock.symbol === selectedSymbol)) {
      setSelectedSymbol(first.symbol);
    }
  }, [liveStocks, selectedSymbol]);

  const movers = useMemo(() => {
    const gainers = [...liveStocks].filter((s) => s.changePercent > 0).sort((a, b) => b.changePercent - a.changePercent);
    const losers = [...liveStocks].filter((s) => s.changePercent < 0).sort((a, b) => a.changePercent - b.changePercent);
    const active = [...liveStocks].sort((a, b) => b.volume - a.volume);
    return { gainers, losers, active };
  }, [liveStocks]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <span className="pulse-dot" />
            <Activity size={14} className="text-bull" />
            <span className="text-xs uppercase tracking-wider text-text-muted">Market Command Center</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-text-primary">Market Command Center</h1>
          <p className="text-sm text-text-secondary">Unified trading dashboard for live markets, watchlists, sentiment, sectors, movers, news, and global risk.</p>
        </div>
        <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-bg-secondary px-3 py-2 text-xs text-text-muted">
          <span className="pulse-dot" />
          Real-time feed active
        </div>
      </div>

      <MarketOverviewCards indices={indices} loading={indicesLoading} />

      {showAddPanel && (
        <Card className="border-accent-blue/30">
          <SectionHeader
            title="Add Stock"
            subtitle="Search NSE symbols or company names"
            action={
              <button onClick={() => setShowAddPanel(false)} className="text-text-muted hover:text-text-primary">
                <X size={14} />
              </button>
            }
          />
          <input
            autoFocus
            value={addQuery}
            onChange={(event) => setAddQuery(event.target.value)}
            placeholder="RELIANCE, TCS, INFY..."
            className="input-base w-full px-3 py-2 text-sm"
          />
          {addError && <p className="mt-2 text-xs text-bear">{addError}</p>}
          {addSearching && <p className="mt-2 text-xs text-text-muted">Searching...</p>}
          <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-4">
            {addResults.map((result) => (
              <button
                key={result.symbol}
                disabled={mutating}
                onClick={async () => {
                  await add(result.symbol);
                  setAddQuery('');
                  setShowAddPanel(false);
                }}
                className="flex items-center justify-between rounded-md border border-border-subtle bg-bg-secondary px-3 py-2 text-left hover:border-border-accent hover:bg-bg-hover disabled:opacity-50"
              >
                <span>
                  <span className="block text-xs font-bold text-text-primary">{result.symbol}</span>
                  <span className="block truncate text-[11px] text-text-muted">{result.name}</span>
                </span>
                <Plus size={13} className="text-accent-blue" />
              </button>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(320px,3fr)]">
        <Card className="min-h-[560px]">
          <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">Primary Chart</p>
              <p className="text-sm text-text-secondary">Candlestick, area, line, volume, OHLC tooltip, and crosshair cursor</p>
            </div>
            {chartError && <span className="rounded-md border border-bear/30 bg-bear/10 px-2 py-1 text-xs text-bear">Chart feed unavailable</span>}
          </div>
          <MasterChart
            data={ohlcv || []}
            symbol={selectedSymbol}
            loading={chartLoading}
            onTimeframeChange={setTimeframe}
          />
        </Card>
        <WatchlistWidget
          stocks={liveStocks}
          livePrices={livePrices}
          selected={selectedSymbol}
          onSelect={setSelectedSymbol}
          onAdd={() => setShowAddPanel(true)}
          onRefresh={refetchWatchlist}
        />
      </div>

      <SentimentAndInsights sentiment={sentiment} insights={insights} />

      <SectorHeatmap sectors={sectors} onSectorClick={setSectorDrilldown} />

      {sectorDrilldown && (
        <Card className="border-accent-blue/30">
          <SectionHeader
            title={`${sectorDrilldown.name} Drill-down`}
            subtitle={`${sectorDrilldown.stocks} tracked constituents · ${sectorDrilldown.changePercent >= 0 ? 'positive' : 'negative'} session`}
            action={<button onClick={() => setSectorDrilldown(null)} className="text-text-muted hover:text-text-primary"><X size={14} /></button>}
          />
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-md border border-border-subtle bg-bg-secondary p-3">
              <p className="text-[10px] uppercase tracking-widest text-text-muted">Sector Value</p>
              <p className="font-mono text-xl font-bold text-text-primary">{sectorDrilldown.value.toLocaleString('en-IN')}</p>
            </div>
            <div className="rounded-md border border-border-subtle bg-bg-secondary p-3">
              <p className="text-[10px] uppercase tracking-widest text-text-muted">Day Change</p>
              <p className={`font-mono text-xl font-bold ${sectorDrilldown.changePercent >= 0 ? 'bull' : 'bear'}`}>
                {sectorDrilldown.changePercent >= 0 ? '+' : ''}{sectorDrilldown.changePercent.toFixed(2)}%
              </p>
            </div>
            <div className="rounded-md border border-border-subtle bg-bg-secondary p-3">
              <p className="text-[10px] uppercase tracking-widest text-text-muted">Breadth Read</p>
              <p className="text-sm text-text-secondary">Leaders are being monitored for relative strength and volume expansion.</p>
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <MoversCard title="Top Gainers" rows={movers.gainers} variant="up" />
        <MoversCard title="Top Losers" rows={movers.losers} variant="down" />
        <MoversCard title="Most Active" rows={movers.active} variant="active" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <WatchlistNews symbols={liveStocks.map((stock) => stock.symbol)} />
        <Card className="min-h-[360px]">
          <NewsWidget symbols={liveStocks.map((stock) => stock.symbol)} limit={10} showHeader={true} />
        </Card>
      </div>

      <GlobalMarketsGrid />
    </div>
  );
}
