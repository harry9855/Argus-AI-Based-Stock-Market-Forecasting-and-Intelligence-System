'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { marketApi, watchlistApi, portfolioApi, alertsApi, aiApi, wsClient } from '@/lib/api';
import {
  mockStocks, mockIndices, mockSectors, mockSentiment,
  mockPrediction, mockSignals, mockInsights, mockPortfolio,
  mockAlerts, globalMarkets, generateOHLCV,
} from '@/lib/mockData';
import type {
  OHLCV, Stock, MarketIndex, SectorPerformance,
  TechnicalSignal, AIInsight, Portfolio, Alert,
  SentimentData, Prediction,
} from '@/types';

// ─── Generic async hook ───────────────────────────────────────────────────────

export function useAsync<T>(
  fetcher: () => Promise<T>,
  deps: unknown[] = [],
  fallback?: T,
) {
  const [data, setData]       = useState<T | null>(fallback ?? null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetcher();
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unknown error');
      if (fallback !== undefined) setData(fallback);
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => { load(); }, [load]);
  return { data, loading, error, refetch: load };
}

// ─── Market hooks ─────────────────────────────────────────────────────────────

export function useIndices() {
  return useAsync<MarketIndex[]>(() => marketApi.getIndices(), [], mockIndices);
}

export function useWatchlist() {
  return useAsync<Stock[]>(() => watchlistApi.getWithQuotes(), [], []);
}

export function useQuote(symbol: string) {
  return useAsync<Stock>(
    () => marketApi.getQuote(symbol),
    [symbol],
    mockStocks.find(s => s.symbol === symbol) || mockStocks[0],
  );
}

export function useOHLCV(symbol: string, timeframe: string | number = '3M') {
  const tf = String(timeframe);
  return useAsync<OHLCV[]>(
    () => marketApi.getOHLCV(symbol, tf),
    [symbol, tf],
    [],
  );
}

export function useChartData(symbol: string, timeframe: string) {
  return useOHLCV(symbol, timeframe);
}

// ─── Real AI hooks — call actual backend ──────────────────────────────────────

export function useSignals(symbol: string) {
  const [data, setData]       = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!symbol) return;
    setLoading(true);
    setError(null);
    try {
      const result = await aiApi.getSignals(symbol);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [symbol]);

  useEffect(() => { load(); }, [load]);
  return { data, loading, error, refetch: load };
}

export function usePrediction(symbol: string, horizon = '7D') {
  const [data, setData]       = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!symbol) return;
    setLoading(true);
    setError(null);
    try {
      const result = await aiApi.predict(symbol, horizon);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [symbol, horizon]);

  useEffect(() => { load(); }, [load]);
  return { data, loading, error, refetch: load };
}

export function useSentiment() {
  const [data, setData]       = useState<SentimentData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    aiApi.getSentiment()
      .then(setData)
      .catch(() => setData(mockSentiment))
      .finally(() => setLoading(false));
  }, []);

  return { data, loading };
}

export function useInsights() {
  return useAsync<AIInsight[]>(() => aiApi.getInsights(), [], mockInsights);
}

// ─── Search ───────────────────────────────────────────────────────────────────

export function useSearch(query: string) {
  const [results, setResults] = useState<{ symbol: string; name: string; sector: string }[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!query || query.length < 1) { setResults([]); return; }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await marketApi.search(query);
        setResults(data);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  return { results, loading };
}

// ─── Watchlist mutations ──────────────────────────────────────────────────────

export function useWatchlistMutations(onSuccess?: () => void) {
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState<string | null>(null);

  const add = async (symbol: string) => {
    setLoading(true); setError(null);
    try {
      await watchlistApi.add(symbol);
      onSuccess?.();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to add';
      // Extract meaningful message from HTTP error
      setError(msg.includes('409') ? `${symbol} is already in your watchlist` :
               msg.includes('404') ? `${symbol} not found on NSE` :
               msg.includes('400') ? 'Watchlist limit reached (30 stocks)' : msg);
    } finally { setLoading(false); }
  };

  const remove = async (symbol: string) => {
    setLoading(true); setError(null);
    try {
      await watchlistApi.remove(symbol);
      onSuccess?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to remove');
    } finally { setLoading(false); }
  };

  return { add, remove, loading, error };
}

// ─── Portfolio ────────────────────────────────────────────────────────────────

export function usePortfolio() {
  return useAsync<Portfolio>(async () => {
    const data = await portfolioApi.get();
    return {
      totalInvested: data.total_invested,
      currentValue: data.current_value,
      totalPnl: data.total_pnl,
      totalPnlPercent: data.total_pnl_percent,
      dayPnl: data.day_pnl,
      dayPnlPercent: data.day_pnl_percent,
      cashBalance: data.cash_balance,
      positions: (data.positions || []).map((p: any) => ({
        symbol: p.symbol,
        name: p.name,
        quantity: p.quantity,
        avgCost: p.avg_cost,
        currentPrice: p.current_price,
        invested: p.invested,
        currentValue: p.current_value,
        pnl: p.pnl,
        pnlPercent: p.pnl_percent,
        dayChange: p.change_percent,
        sector: p.sector,
      })),
    };
  }, [], mockPortfolio);
}

export function useAlerts() {
  return useAsync<Alert[]>(async () => (await alertsApi.get()).map((a: any) => ({
    id: a.id,
    symbol: a.symbol,
    type: a.alert_type,
    condition: a.condition,
    value: a.value,
    isActive: a.is_active,
    triggeredAt: a.triggered_at,
    createdAt: a.created_at,
  })), [], mockAlerts);
}

// ─── Mock-backed stubs ────────────────────────────────────────────────────────

export function useStocks() {
  return useAsync<Stock[]>(() => Promise.resolve(mockStocks), [], mockStocks);
}

export function useSectors() {
  return useAsync<SectorPerformance[]>(() => Promise.resolve(mockSectors), [], mockSectors);
}

export function useGlobalMarkets() {
  return useAsync(() => Promise.resolve(globalMarkets), [], globalMarkets);
}

// ─── Live prices via WebSocket ────────────────────────────────────────────────

export type LivePrice = {
  price: number;
  change: number;
  changePercent: number;
  volume: number;
};

export function useLivePrices(symbols: string[]) {
  const [prices, setPrices]   = useState<Record<string, LivePrice>>({});
  const [mounted, setMounted] = useState(false);
  const symbolKey = symbols.join(',');
  const symbolSet = useMemo(() => new Set(symbolKey.split(',').filter(Boolean)), [symbolKey]);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!mounted || symbolSet.size === 0) return;
    wsClient.connect();
    const unsub = wsClient.onTick((tick) => {
      if (!symbolSet.has(tick.symbol)) return;
      setPrices(prev => ({
        ...prev,
        [tick.symbol]: {
          price:         tick.ltp,
          change:        tick.change,
          changePercent: tick.change_percent,
          volume:        tick.volume,
        },
      }));
    });
    return () => { unsub(); };
  }, [mounted, symbolKey, symbolSet]);

  return prices;
}

export function useDebounce<T>(value: T, delay = 300): T {
  const [dv, setDv] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDv(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return dv;
}
