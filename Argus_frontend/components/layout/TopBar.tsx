'use client';

import { Bell, ChevronDown, Menu, Moon, Sun } from 'lucide-react';
import { SearchDropdown } from '@/components/market/SearchDropdown';
import { useLivePrices } from '@/lib/hooks';
import { useAppStore } from '@/lib/store';

const TICKER_SYMBOLS = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK'];

export function TopBar({ onMenuClick }: { onMenuClick: () => void }) {
  const { theme, setTheme, unreadCount } = useAppStore();
  const livePrices = useLivePrices(TICKER_SYMBOLS);

  return (
    <header
      className="glass flex flex-shrink-0 items-center justify-between gap-3 border-b border-border-subtle px-4"
      style={{ height: 'var(--topbar-height)' }}
    >
      <div className="flex min-w-0 items-center gap-3">
        <button
          onClick={onMenuClick}
          className="p-1.5 text-text-secondary transition-colors hover:text-text-primary md:hidden"
        >
          <Menu size={18} />
        </button>

        <div className="hidden items-center gap-4 overflow-hidden font-mono text-xs lg:flex">
          <div className="flex items-center gap-1.5">
            <span className="pulse-dot" />
            <span className="text-[10px] uppercase tracking-wider text-text-muted">Live NSE</span>
          </div>
          {Object.entries(livePrices).slice(0, 3).map(([sym, data]) => {
            const price = data?.price ?? 0;
            const chg = data?.changePercent ?? 0;
            return (
              <div key={sym} className="flex items-center gap-1.5">
                <span className="text-text-muted">{sym}</span>
                <span className="font-medium text-text-primary">Rs {price.toLocaleString('en-IN')}</span>
                <span className={chg >= 0 ? 'bull' : 'bear'}>
                  {chg >= 0 ? '+' : ''}{chg.toFixed(2)}%
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <SearchDropdown />

      <div className="flex items-center gap-1">
        <button
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="btn btn-ghost h-8 w-8 p-2"
          title="Toggle theme"
        >
          {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
        </button>

        <button className="btn btn-ghost relative h-8 w-8 p-2" title="Alerts">
          <Bell size={13} />
          {unreadCount > 0 && (
            <span className="absolute right-0.5 top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-accent-red text-[9px] font-bold text-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>

        <button className="ml-1 flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-bg-hover">
          <div className="flex h-6 w-6 items-center justify-center rounded-full border border-accent-blue/30 bg-accent-blue/20 text-[10px] font-bold text-accent-blue">
            A
          </div>
          <ChevronDown size={11} className="hidden text-text-muted sm:block" />
        </button>
      </div>
    </header>
  );
}
