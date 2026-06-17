/**
 * ARGUS API Service Layer — complete with real AI endpoints
 */

import type { OHLCV, Stock, MarketIndex } from '@/types';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
export const WS_URL = (process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:8000') + '/ws/market';

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`${res.status} — ${path}`);
  return res.json();
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${res.status} — ${path}`);
  return res.json();
}

async function del<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`${res.status} — ${path}`);
  return res.json();
}

function mapQuote(q: any): Stock {
  return {
    symbol:        q.symbol,
    name:          q.name,
    price:         q.price,
    change:        q.change,
    changePercent: q.change_percent,
    volume:        q.volume,
    marketCap:     q.market_cap,
    pe:            q.pe,
    high52w:       q.high_52w,
    low52w:        q.low_52w,
    sector:        q.sector || 'Index',
  };
}

function mapIndex(q: any): MarketIndex {
  return {
    name:          q.name || q.symbol,
    value:         q.price,
    change:        q.change,
    changePercent: q.change_percent,
    high:          q.high,
    low:           q.low,
  };
}

function mapOHLCV(c: any): OHLCV {
  return {
    timestamp: c.timestamp,
    date:      c.date,
    open:      c.open,
    high:      c.high,
    low:       c.low,
    close:     c.close,
    volume:    c.volume,
  };
}

// ─── Market ───────────────────────────────────────────────────────────────────

export const marketApi = {
  getQuote:  async (symbol: string): Promise<Stock> => mapQuote(await get(`/api/market/quote/${symbol}`)),
  getIndices: async (): Promise<MarketIndex[]> => (await get<any[]>('/api/market/indices')).map(mapIndex),
  getOHLCV:  async (symbol: string, timeframe = '3M'): Promise<OHLCV[]> =>
    (await get<any[]>(`/api/market/ohlcv/${symbol}?timeframe=${timeframe}`)).map(mapOHLCV),
  search:    async (query: string) =>
    get<{ symbol: string; name: string; sector: string }[]>(`/api/market/search?q=${encodeURIComponent(query)}`),
  getQuotes: async (symbols: string[]): Promise<Stock[]> =>
    (await get<any[]>(`/api/market/quotes?symbols=${symbols.join(',')}`)).map(mapQuote),
};

export const fundamentalApi = {
  get: (symbol: string) => get<any>(`/api/fundamental/${symbol}`),
  getQuick: (symbol: string) => get<any>(`/api/fundamental/quick/${symbol}`),
};

// ─── Watchlist ────────────────────────────────────────────────────────────────

export const watchlistApi = {
  getWithQuotes: async (): Promise<Stock[]> =>
    (await get<any[]>('/api/watchlist/with-quotes')).map(mapQuote),
  get:    () => get<any[]>('/api/watchlist/'),
  add:    (symbol: string) => post('/api/watchlist/add', { symbol }),
  remove: (symbol: string) => del(`/api/watchlist/${symbol}`),
};

export const portfolioApi = {
  get: () => get<any>('/api/portfolio/'),
};

export const alertsApi = {
  get: () => get<any[]>('/api/alerts/'),
};

// ─── AI — real backend calls ──────────────────────────────────────────────────

export const aiApi = {
  /** Real calculated RSI, MACD, EMA, ADX, OBV, Pivot signals */
  getSignals: (symbol: string) => get<any>(`/api/ai/signals/${symbol}`),

  /** Rule-based prediction using real TA (ML in Step 6) */
  predict: (symbol: string, horizon = '7D') =>
    get<any>(`/api/ai/predict/${symbol}?horizon=${horizon}`),

  /** Real sentiment from NIFTY 50 momentum */
  getSentiment: () => get<any>('/api/ai/sentiment'),
  getOptionsContext: (symbol: string) => get<any>(`/api/ai/oi/${symbol}`),

  getInsights: () => get<any[]>('/api/ai/insights'),

  chat: (message: string, history: any[]) =>
    post<any>('/api/ai/chat', { message, history }),

  /** Lean walk-forward ensemble prediction */
  smartPredict: (symbol: string, horizon = '1M', forceRetrain = false) =>
    get<any>(`/api/ai/smart-predict/${symbol}?horizon=${horizon}${forceRetrain ? '&force_retrain=true' : ''}`),

  mlStatus: () => get<any>('/api/ai/ml/status'),

  /** News + sentiment for a stock */
  getStockNews: (symbol: string, limit = 10) =>
    get<any>(`/api/ai/news/${symbol}?limit=${limit}`),

  /** General market news */
  getMarketNews: (limit = 20) =>
    get<any>(`/api/ai/news?limit=${limit}`),
};

export const chatApi = {
  query: (message: string, mode: string, conversationId = 'default') =>
    post<any>('/api/chat/query', { message, mode, conversation_id: conversationId }),
  analyzeStock: (symbol: string, conversationId = 'default') =>
    post<any>('/api/chat/analyze-stock', { symbol, conversation_id: conversationId }),
  portfolioReview: () => post<any>('/api/chat/portfolio-review', {}),
  explain: (topic: string) => post<any>('/api/chat/explain', { topic }),
  history: (conversationId = 'default') =>
    get<any[]>(`/api/chat/history?conversation_id=${encodeURIComponent(conversationId)}`),
  clearHistory: (conversationId = 'default') =>
    del<any>(`/api/chat/history?conversation_id=${encodeURIComponent(conversationId)}`),
  status: () => get<any>('/api/chat/status'),
};

// ─── WebSocket ────────────────────────────────────────────────────────────────

type TickPayload = {
  symbol: string;
  ltp: number;
  change: number;
  change_percent: number;
  volume: number;
  timestamp: string;
};

class MarketWebSocket {
  private ws: WebSocket | null = null;
  private handlers: ((tick: TickPayload) => void)[] = [];
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connected = false;

  connect() {
    if (typeof window === 'undefined' || this.connected) return;
    this.connected = true;
    this._open();
  }

  private _open() {
    try {
      this.ws = new WebSocket(WS_URL);
      this.ws.onopen    = () => { this.reconnectAttempts = 0; };
      this.ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'TICK') this.handlers.forEach(h => h(msg.payload));
        } catch {}
      };
      this.ws.onclose = () => {
        if (!this.connected) return;
        const delay = Math.min(3000 * (this.reconnectAttempts + 1), 30000);
        this.reconnectTimer = setTimeout(() => { this.reconnectAttempts++; this._open(); }, delay);
      };
      this.ws.onerror = () => {};
    } catch {}
  }

  onTick(handler: (tick: TickPayload) => void) {
    this.handlers.push(handler);
    return () => { this.handlers = this.handlers.filter(h => h !== handler); };
  }

  disconnect() {
    this.connected = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }
}

export const wsClient = new MarketWebSocket();
