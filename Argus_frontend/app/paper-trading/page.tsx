'use client';

import { useState, useEffect, useCallback } from 'react';
import { Target, TrendingUp, TrendingDown, Plus, X, RefreshCw, RotateCcw, AlertCircle } from 'lucide-react';
import { Card, MetricCard, Badge, SectionHeader, SignalBadge, Skeleton } from '@/components/ui';
import { useWatchlist, useLivePrices, useSignals } from '@/lib/hooks';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

export default function PaperTrading() {
  const [positions,    setPositions]    = useState<any[]>([]);
  const [trades,       setTrades]       = useState<any[]>([]);
  const [cash,         setCash]         = useState(500000);
  const [loading,      setLoading]      = useState(true);
  const [tradeLoading, setTradeLoading] = useState(false);
  const [showForm,     setShowForm]     = useState(false);
  const [showReset,    setShowReset]    = useState(false);
  const [successMsg,   setSuccessMsg]   = useState('');
  const [formError,    setFormError]    = useState('');
  const [form,         setForm]         = useState({ symbol: '', quantity: '', price: '', type: 'BUY', notes: '' });
  const [selectedSym,  setSelectedSym]  = useState('RELIANCE');

  const { data: watchlist }   = useWatchlist();
  const watchSymbols          = watchlist?.map(s => s.symbol) || [];
  const livePrices            = useLivePrices(watchSymbols);
  const { data: signalData }  = useSignals(selectedSym);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [portRes, tradeRes] = await Promise.all([
        fetch(`${API}/api/portfolio/summary`),
        fetch(`${API}/api/portfolio/trades?limit=20`),
      ]);
      if (portRes.ok) {
        const summary = await portRes.json();
        setCash(summary.cash_balance || 500000);
      }
      if (tradeRes.ok) {
        const allTrades = await tradeRes.json();
        setTrades(allTrades.filter((t: any) => t.source === 'paper'));
      }

      // Fetch full portfolio for paper positions
      const fullRes = await fetch(`${API}/api/portfolio/`);
      if (fullRes.ok) {
        const full = await fullRes.json();
        setPositions(full.positions?.filter((p: any) => p.source === 'paper') || []);
        setCash(full.cash_balance || 500000);
      }
    } catch {}
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const showSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 4000);
  };

  const placeTrade = async () => {
    setFormError('');
    const symbol   = form.symbol.toUpperCase().trim();
    const quantity = parseInt(form.quantity);
    if (!symbol)   return setFormError('Select a stock');
    if (!quantity || quantity <= 0) return setFormError('Enter valid quantity');

    setTradeLoading(true);
    try {
      const res = await fetch(`${API}/api/portfolio/trade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol, quantity, trade_type: form.type,
          price: parseFloat(form.price) || undefined,
          notes: form.notes || `Paper ${form.type}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.detail || 'Trade failed');
      } else {
        showSuccess(data.message);
        setForm({ symbol: '', quantity: '', price: '', type: 'BUY', notes: '' });
        setShowForm(false);
        await fetchData();
      }
    } catch { setFormError('Network error'); }
    finally { setTradeLoading(false); }
  };

  const resetPaper = async () => {
    try {
      await fetch(`${API}/api/portfolio/reset`, { method: 'POST' });
      setShowReset(false);
      showSuccess('Paper portfolio reset to ₹5,00,000');
      await fetchData();
    } catch {}
  };

  const totalValue   = positions.reduce((s, p) => s + (p.current_value || 0), 0);
  const totalPnl     = positions.reduce((s, p) => s + (p.pnl || 0), 0);
  const totalInvested= positions.reduce((s, p) => s + (p.invested || 0), 0);
  const signals      = signalData?.signals || [];
  const overallSig   = signals.filter((s: any) => s.signal === 'BUY').length > signals.filter((s: any) => s.signal === 'SELL').length ? 'BUY' : 'SELL';

  return (
    <div className="space-y-5">
      <div className="fade-in flex items-start justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Target size={16} className="text-accent-amber" />
            <span className="text-text-muted text-xs uppercase tracking-wider">Paper Trading Simulator</span>
          </div>
          <h1 className="font-display font-bold text-2xl text-text-primary">Paper Trading</h1>
          <p className="text-text-secondary text-sm">Practice trading with ₹5,00,000 virtual money · No real money at risk</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchData} className="btn btn-ghost text-xs flex items-center gap-1.5">
            <RefreshCw size={12} /> Refresh
          </button>
          <button onClick={() => setShowReset(true)}
            className="btn btn-ghost text-xs flex items-center gap-1.5 text-bear border-bear/30 hover:bg-bear/10">
            <RotateCcw size={12} /> Reset
          </button>
          <button onClick={() => { setShowForm(v => !v); setFormError(''); }}
            className="btn btn-primary text-xs flex items-center gap-1.5">
            <Plus size={12} /> Place Trade
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="fade-in p-3 rounded-lg bg-bull/10 border border-bull/25 text-sm text-bull">✅ {successMsg}</div>
      )}

      {showReset && (
        <Card className="fade-in border-bear/20">
          <p className="text-sm font-semibold text-text-primary mb-1">Reset Paper Portfolio?</p>
          <p className="text-xs text-text-muted mb-3">Clears all paper positions. Restores ₹5,00,000 virtual balance.</p>
          <div className="flex gap-2">
            <button onClick={resetPaper} className="btn btn-sell text-xs">Yes, Reset</button>
            <button onClick={() => setShowReset(false)} className="btn btn-ghost text-xs">Cancel</button>
          </div>
        </Card>
      )}

      {/* Trade form */}
      {showForm && (
        <Card className="fade-in border-accent-blue/20">
          <div className="flex items-center justify-between mb-4">
            <SectionHeader title="Place Paper Trade" subtitle={`Virtual cash available: ₹${cash.toLocaleString('en-IN')}`} />
            <button onClick={() => setShowForm(false)} className="text-text-muted hover:text-text-primary"><X size={16} /></button>
          </div>
          <div className="flex gap-2 mb-4">
            {['BUY', 'SELL'].map(t => (
              <button key={t} onClick={() => setForm(f => ({ ...f, type: t }))}
                className={`flex-1 py-2.5 rounded-lg text-sm font-bold transition-all ${
                  form.type === t
                    ? t === 'BUY' ? 'bg-bull/20 border-2 border-bull/40 text-bull' : 'bg-bear/20 border-2 border-bear/40 text-bear'
                    : 'bg-bg-secondary border border-border-subtle text-text-muted'
                }`}>{t}</button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Stock *</label>
              <select value={form.symbol} onChange={e => { setForm(f => ({ ...f, symbol: e.target.value })); setSelectedSym(e.target.value); }}
                className="input-base w-full px-3 py-2 text-sm">
                <option value="">Select stock...</option>
                {watchlist?.filter(s => !s.symbol.startsWith('^')).map(s => (
                  <option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Quantity *</label>
              <input type="number" value={form.quantity} min="1"
                onChange={e => setForm(f => ({ ...f, quantity: e.target.value }))}
                placeholder="e.g. 10" className="input-base w-full px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Price ₹ (blank = live)</label>
              <input type="number" value={form.price}
                onChange={e => setForm(f => ({ ...f, price: e.target.value }))}
                placeholder={form.symbol && livePrices[form.symbol] ? `₹${livePrices[form.symbol].price.toLocaleString('en-IN')}` : 'Live price'}
                className="input-base w-full px-3 py-2 text-sm" />
            </div>
          </div>

          {/* Signal hint */}
          {form.symbol && signals.length > 0 && (
            <div className="mt-3 p-2.5 rounded-lg bg-bg-secondary border border-border-subtle flex items-center gap-3 text-xs">
              <span className="text-text-muted">AI Signal for {form.symbol}:</span>
              <SignalBadge signal={overallSig as 'BUY' | 'SELL' | 'NEUTRAL'} />
              <span className="text-text-muted">RSI: {signalData?.rsi?.toFixed(1)}</span>
            </div>
          )}

          {form.symbol && form.quantity && (() => {
            const qty   = parseInt(form.quantity) || 0;
            const price = parseFloat(form.price) || livePrices[form.symbol]?.price || 0;
            const total = qty * price;
            return (
              <div className="mt-2 p-2 rounded-lg bg-bg-secondary border border-border-subtle font-mono text-xs flex gap-6">
                <span className="text-text-muted">Qty: <span className="text-text-primary">{qty}</span></span>
                <span className="text-text-muted">Price: <span className="text-text-primary">₹{price.toLocaleString('en-IN')}</span></span>
                <span className="text-text-muted">Total: <span className={form.type === 'BUY' ? 'bear' : 'bull'}>
                  {form.type === 'BUY' ? '-' : '+'}₹{total.toLocaleString('en-IN')}
                </span></span>
              </div>
            );
          })()}

          {formError && <p className="text-xs text-bear mt-2 flex items-center gap-1"><AlertCircle size={11} />{formError}</p>}

          <div className="flex gap-2 mt-4">
            <button onClick={placeTrade} disabled={tradeLoading}
              className={`btn text-xs disabled:opacity-50 ${form.type === 'BUY' ? 'btn-buy' : 'btn-sell'}`}>
              {tradeLoading ? 'Placing...' : `Place ${form.type}`}
            </button>
            <button onClick={() => setShowForm(false)} className="btn btn-ghost text-xs">Cancel</button>
          </div>
        </Card>
      )}

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 fade-in fade-in-1">
        <MetricCard title="Virtual Cash" value={`₹${(cash/1000).toFixed(1)}K`} icon={<Target size={15} />} mono={false} highlight />
        <MetricCard title="Positions Value" value={`₹${(totalValue/1000).toFixed(1)}K`} icon={<TrendingUp size={15} />} mono={false} />
        <MetricCard title="Unrealised P&L"
          value={`${totalPnl >= 0 ? '+' : ''}₹${(totalPnl/1000).toFixed(1)}K`}
          change={totalInvested > 0 ? { value: Math.abs(totalPnl/totalInvested*100), isPositive: totalPnl >= 0 } : undefined}
          icon={totalPnl >= 0 ? <TrendingUp size={15} /> : <TrendingDown size={15} />}
          mono={false} />
        <MetricCard title="Total Trades" value={trades.length} icon={<Target size={15} />} mono={false} />
      </div>

      {/* Positions + Trades */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 fade-in fade-in-2">
        {/* Open positions */}
        <Card>
          <SectionHeader title="Open Positions" subtitle={`${positions.length} active`} />
          {loading ? (
            <div className="space-y-2">{[1,2,3].map(i => <Skeleton key={i} className="h-12" />)}</div>
          ) : positions.length === 0 ? (
            <div className="flex flex-col items-center py-8 text-text-muted">
              <Target size={28} className="mb-3 opacity-20" />
              <p className="text-sm">No open positions</p>
              <p className="text-xs mt-1">Place a paper trade to start</p>
              <button onClick={() => setShowForm(true)} className="btn btn-primary text-xs mt-3">
                <Plus size={11} /> Place Trade
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              {positions.map((pos: any) => (
                <div key={pos.symbol} className="flex items-center justify-between p-2.5 rounded-lg bg-bg-secondary border border-border-subtle">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">{pos.symbol}</p>
                    <p className="text-[11px] text-text-muted font-mono">
                      {pos.quantity} × ₹{pos.avg_cost.toLocaleString('en-IN')} avg
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm text-text-primary">₹{pos.current_price.toLocaleString('en-IN')}</p>
                    <p className={`font-mono text-xs font-semibold ${pos.pnl >= 0 ? 'bull' : 'bear'}`}>
                      {pos.pnl >= 0 ? '+' : ''}₹{pos.pnl.toFixed(0)} ({pos.pnl_percent.toFixed(2)}%)
                    </p>
                  </div>
                </div>
              ))}
              <div className="pt-2 border-t border-border-subtle flex justify-between text-xs font-mono">
                <span className="text-text-muted">Total P&L</span>
                <span className={`font-semibold ${totalPnl >= 0 ? 'bull' : 'bear'}`}>
                  {totalPnl >= 0 ? '+' : ''}₹{totalPnl.toFixed(0)}
                </span>
              </div>
            </div>
          )}
        </Card>

        {/* Recent trades */}
        <Card>
          <SectionHeader title="Recent Paper Trades" subtitle="Last 20 transactions" />
          {loading ? (
            <div className="space-y-2">{[1,2,3].map(i => <Skeleton key={i} className="h-12" />)}</div>
          ) : trades.length === 0 ? (
            <div className="flex flex-col items-center py-8 text-text-muted">
              <p className="text-sm">No paper trades yet</p>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {trades.slice(0, 20).map((t: any) => (
                <div key={t.id} className="flex items-center justify-between p-2.5 rounded-lg bg-bg-secondary border border-border-subtle">
                  <div className="flex items-center gap-2">
                    <Badge variant={t.trade_type === 'BUY' ? 'buy' : 'sell'}>{t.trade_type}</Badge>
                    <div>
                      <p className="text-xs font-semibold text-text-primary">{t.symbol}</p>
                      <p className="text-[10px] text-text-muted font-mono">{t.quantity} × ₹{t.price.toLocaleString('en-IN')}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`font-mono text-xs font-semibold ${t.trade_type === 'BUY' ? 'bear' : 'bull'}`}>
                      {t.trade_type === 'BUY' ? '-' : '+'}₹{t.total_value.toLocaleString('en-IN')}
                    </p>
                    <p className="text-[10px] text-text-muted">
                      {new Date(t.created_at).toLocaleDateString('en-IN', { day:'2-digit', month:'short' })}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Signal panel */}
      <Card className="fade-in fade-in-3">
        <SectionHeader title="AI Signal Before You Trade"
          subtitle="Check technical signals before placing a trade" />
        <div className="flex flex-wrap gap-2 mb-4">
          {watchlist?.filter(s => !s.symbol.startsWith('^')).map(s => (
            <button key={s.symbol} onClick={() => setSelectedSym(s.symbol)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${
                selectedSym === s.symbol
                  ? 'bg-accent-blue/15 border-accent-blue/30 text-accent-blue'
                  : 'border-border-subtle text-text-secondary hover:bg-bg-hover'
              }`}>{s.symbol}</button>
          ))}
        </div>
        {signals.length === 0 ? (
          <p className="text-xs text-text-muted text-center py-4">Select a stock to see AI signals</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {signals.slice(0, 8).map((sig: any) => (
              <div key={sig.indicator} className="p-3 rounded-lg bg-bg-secondary border border-border-subtle">
                <p className="text-[11px] text-text-muted mb-1">{sig.indicator}</p>
                <SignalBadge signal={sig.signal as 'BUY' | 'SELL' | 'NEUTRAL'} />
                <p className="font-mono text-xs text-text-secondary mt-1">
                  {typeof sig.value === 'number' ? sig.value.toFixed(1) : sig.value}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
