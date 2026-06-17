'use client';

import { useState } from 'react';
import { Search } from 'lucide-react';
import { useSearch } from '@/lib/hooks';

export function SymbolSearch({
  onSelect,
  placeholder = 'Search NSE or BSE symbol...',
}: {
  onSelect: (symbol: string) => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const { results, loading } = useSearch(query);

  const choose = (symbol: string) => {
    onSelect(symbol.toUpperCase());
    setQuery('');
    setOpen(false);
  };

  return (
    <div className="relative min-w-[240px]">
      <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
      <input
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && query.trim()) choose(query.trim());
          if (e.key === 'Escape') setOpen(false);
        }}
        placeholder={placeholder}
        className="input-base w-full py-2 pl-8 pr-3 text-xs"
      />
      {open && query && (
        <div className="absolute z-50 mt-2 w-full max-h-72 overflow-y-auto card p-1 shadow-card">
          {loading && <p className="px-3 py-2 text-xs text-text-muted">Searching...</p>}
          {!loading && results.map((item) => (
            <button
              key={item.symbol}
              onClick={() => choose(item.symbol)}
              className="w-full rounded-lg px-3 py-2 text-left hover:bg-bg-hover"
            >
              <p className="text-xs font-semibold text-text-primary">{item.symbol}</p>
              <p className="truncate text-[10px] text-text-muted">{item.name}</p>
            </button>
          ))}
          {!loading && results.length === 0 && (
            <button onClick={() => choose(query)} className="w-full rounded-lg px-3 py-2 text-left hover:bg-bg-hover">
              <p className="text-xs font-semibold text-accent-blue">Analyse {query.toUpperCase()}</p>
              <p className="text-[10px] text-text-muted">Try the exact NSE symbol or a `.BO` BSE symbol</p>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
