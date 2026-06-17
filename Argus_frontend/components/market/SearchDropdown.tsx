'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { useSearch, useWatchlistMutations } from '@/lib/hooks';
import { mockStocks } from '@/lib/mockData';

type SearchItem = {
  symbol: string;
  name: string;
  exchange: 'NSE' | 'BSE' | 'ETF' | 'INDEX';
  price: number;
  changePercent: number;
  tag?: string;
};

const QUICK_ACCESS = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'SBIN', 'ICICIBANK', 'ITC', 'LT'];

const STATIC_RESULTS: SearchItem[] = [
  ...mockStocks.map((s) => ({
    symbol: s.symbol,
    name: s.name,
    exchange: 'NSE' as const,
    price: s.price,
    changePercent: s.changePercent,
  })),
  { symbol: 'NIFTY50', name: 'NIFTY 50 Index', exchange: 'INDEX', price: 23450.75, changePercent: 1.62 },
  { symbol: 'SENSEX', name: 'BSE Sensex Index', exchange: 'INDEX', price: 77418.9, changePercent: 1.43 },
  { symbol: 'BANKNIFTY', name: 'NIFTY Bank Index', exchange: 'INDEX', price: 50214.4, changePercent: -0.43 },
  { symbol: 'NIFTYBEES', name: 'Nippon India ETF Nifty BeES', exchange: 'ETF', price: 262.4, changePercent: 0.72 },
  { symbol: 'GOLDBEES', name: 'Nippon India ETF Gold BeES', exchange: 'ETF', price: 64.2, changePercent: 0.85 },
  { symbol: 'RELIANCE.BO', name: 'Reliance Industries Ltd', exchange: 'BSE', price: 2855.1, changePercent: 1.61 },
  { symbol: 'INFY.BO', name: 'Infosys Ltd', exchange: 'BSE', price: 1156.4, changePercent: -0.3 },
];

const TRENDING = [
  { label: 'Most viewed', symbol: 'RELIANCE' },
  { label: 'Highest volume', symbol: 'ICICIBANK' },
  { label: 'Most searched', symbol: 'INFY' },
];

function marketItem(symbol: string): SearchItem {
  return STATIC_RESULTS.find((item) => item.symbol.replace('.BO', '') === symbol) || {
    symbol,
    name: `${symbol} Ltd`,
    exchange: 'NSE',
    price: 0,
    changePercent: 0,
  };
}

function ResultRow({
  item,
  active,
  onSelect,
}: {
  item: SearchItem;
  active: boolean;
  onSelect: (item: SearchItem) => void;
}) {
  const isUp = item.changePercent >= 0;
  return (
    <button
      onMouseDown={(event) => {
        event.preventDefault();
        onSelect(item);
      }}
      className={`grid w-full grid-cols-[1fr_auto_auto] items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors ${
        active ? 'bg-accent-blue/15' : 'hover:bg-bg-hover'
      }`}
    >
      <span className="min-w-0">
        <span className="block text-xs font-bold text-text-primary">{item.symbol}</span>
        <span className="block truncate text-[11px] text-text-muted">{item.name}</span>
      </span>
      <span className="rounded border border-border-subtle px-1.5 py-0.5 text-[10px] font-semibold text-text-secondary">
        {item.exchange}
      </span>
      <span className="text-right font-mono text-[11px]">
        <span className="block text-text-primary">Rs {item.price.toLocaleString('en-IN')}</span>
        <span className={isUp ? 'bull' : 'bear'}>{isUp ? '+' : ''}{item.changePercent.toFixed(2)}%</span>
      </span>
    </button>
  );
}

export function SearchDropdown() {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  const { results, loading } = useSearch(query);
  const { add, loading: adding } = useWatchlistMutations(() => {
    setNotice('Added to watchlist');
    setTimeout(() => setNotice(''), 1600);
  });

  useEffect(() => {
    const stored = window.localStorage.getItem('argus_recent_searches');
    if (stored) setRecent(JSON.parse(stored));
  }, []);

  const filtered = useMemo<SearchItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const apiItems = results.map((r) => ({
      symbol: r.symbol,
      name: r.name,
      exchange: 'NSE' as const,
      price: marketItem(r.symbol).price,
      changePercent: marketItem(r.symbol).changePercent,
    }));
    const staticItems = STATIC_RESULTS.filter((item) =>
      `${item.symbol} ${item.name} ${item.exchange}`.toLowerCase().includes(q),
    );
    const map = new Map<string, SearchItem>();
    [...apiItems, ...staticItems].forEach((item) => map.set(item.symbol, item));
    return Array.from(map.values()).slice(0, 18);
  }, [query, results]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filtered.length]);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const persistRecent = (symbol: string) => {
    const next = [symbol, ...recent.filter((item) => item !== symbol)].slice(0, 6);
    setRecent(next);
    window.localStorage.setItem('argus_recent_searches', JSON.stringify(next));
  };

  const selectItem = async (item: SearchItem) => {
    persistRecent(item.symbol);
    await add(item.symbol.replace('.BO', ''));
    setQuery('');
    setOpen(false);
  };

  const handleKeyDown = async (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) setOpen(true);
    if (event.key === 'Escape') {
      setOpen(false);
      setQuery('');
      return;
    }
    if (!filtered.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((idx) => (idx + 1) % filtered.length);
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((idx) => (idx - 1 + filtered.length) % filtered.length);
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      await selectItem(filtered[activeIndex]);
    }
  };

  return (
    <div className="relative flex-1 max-w-xl" ref={rootRef}>
      <Search size={14} className="absolute left-3 top-1/2 z-10 -translate-y-1/2 text-text-muted" />
      <input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder="Search stocks, ETFs, indices..."
        className="input-base h-10 w-full pl-9 pr-9 text-sm"
        autoComplete="off"
      />
      {query && (
        <button
          onClick={() => {
            setQuery('');
            setOpen(false);
          }}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary"
        >
          <X size={13} />
        </button>
      )}

      {open && (
        <div className="command-search-panel">
          {notice && <div className="border-b border-border-subtle px-3 py-2 text-xs text-bull">{notice}</div>}
          <div className="max-h-[inherit] overflow-y-auto p-3">
            {!query && (
              <div className="space-y-4">
                <section>
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-text-muted">Quick Access</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {QUICK_ACCESS.map((symbol) => {
                      const item = marketItem(symbol);
                      return (
                        <button
                          key={symbol}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            selectItem(item);
                          }}
                          className="flex items-center justify-between rounded-md border border-border-subtle bg-bg-secondary px-3 py-2 hover:border-border-accent hover:bg-bg-hover"
                        >
                          <span className="text-xs font-bold text-text-primary">{symbol}</span>
                          <Plus size={12} className="text-text-muted" />
                        </button>
                      );
                    })}
                  </div>
                </section>
                <section>
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-text-muted">Recent Searches</p>
                  {recent.length ? (
                    <div className="flex flex-wrap gap-2">
                      {recent.map((symbol) => (
                        <button key={symbol} onMouseDown={() => setQuery(symbol)} className="rounded-md border border-border-subtle px-2 py-1 text-xs text-text-secondary hover:text-text-primary">
                          {symbol}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-text-muted">No recent searches yet.</p>
                  )}
                </section>
                <section>
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-text-muted">Trending Stocks</p>
                  <div className="space-y-1">
                    {TRENDING.map((item) => (
                      <button key={item.label} onMouseDown={() => setQuery(item.symbol)} className="flex w-full items-center justify-between rounded-md px-2 py-2 text-xs hover:bg-bg-hover">
                        <span className="text-text-muted">{item.label}</span>
                        <span className="font-bold text-text-primary">{item.symbol}</span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {query && (
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">Search Results</p>
                  {loading && <span className="text-[10px] text-text-muted">Searching...</span>}
                </div>
                <div className="space-y-1">
                  {filtered.map((item, index) => (
                    <ResultRow key={item.symbol} item={item} active={index === activeIndex} onSelect={selectItem} />
                  ))}
                </div>
                {!loading && filtered.length === 0 && (
                  <p className="rounded-md border border-border-subtle px-3 py-6 text-center text-xs text-text-muted">
                    No result for &quot;{query}&quot;.
                  </p>
                )}
              </section>
            )}
            {adding && <p className="mt-3 text-center text-[10px] text-text-muted">Updating watchlist...</p>}
          </div>
        </div>
      )}
    </div>
  );
}
