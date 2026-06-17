'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Wallet, TrendingUp, TrendingDown, PieChart, BarChart3,
  Plus, X, Trash2, RefreshCw, RotateCcw, Upload, FileText,
  AlertCircle, CheckCircle, Info
} from 'lucide-react';
import { Card, MetricCard, Badge, SectionHeader, Tabs, Skeleton } from '@/components/ui';
import { PriceAreaChart } from '@/components/charts';
import { useWatchlist, useLivePrices } from '@/lib/hooks';
import { generateOHLCV } from '@/lib/mockData';
import { PieChart as RePie, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
const SECTOR_COLORS = ['#3b82f6','#10b981','#f59e0b','#8b5cf6','#ef4444','#06b6d4','#ec4899','#14b8a6','#f97316'];

type PortfolioData = {
  positions:         any[];
  total_invested:    number;
  current_value:     number;
  total_pnl:         number;
  total_pnl_percent: number;
  day_pnl:           number;
  day_pnl_percent:   number;
  cash_balance:      number;
  total_value:       number;
  positions_count:   number;
};

export default function Portfolio() {
  const [tab,           setTab]          = useState('Positions');
  const [portfolio,     setPortfolio]    = useState<PortfolioData | null>(null);
  const [trades,        setTrades]       = useState<any[]>([]);
  const [loading,       setLoading]      = useState(true);
  const [tradeLoading,  setTradeLoading] = useState(false);
  const [importLoading, setImportLoading]= useState(false);

  // Panels
  const [showAddManual,  setShowAddManual]  = useState(false);
  const [showImportCSV,  setShowImportCSV]  = useState(false);
  const [showReset,      setShowReset]      = useState(false);

  // Form state
  const [manualForm, setManualForm] = useState({ symbol: '', quantity: '', avg_cost: '', notes: '' });
  const [formError,  setFormError]  = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [importResult, setImportResult] = useState<any>(null);
  const [selectedBroker, setSelectedBroker] = useState('groww');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const { data: watchlist } = useWatchlist();
  const watchSymbols = watchlist?.map(s => s.symbol) || [];
  const livePrices   = useLivePrices(watchSymbols);

  // ── Data fetchers ──────────────────────────────────────────────────────────
  const fetchPortfolio = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/portfolio/`);
      if (res.ok) setPortfolio(await res.json());
    } catch {}
    finally { setLoading(false); }
  }, []);

  const fetchTrades = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/portfolio/trades?limit=100`);
      if (res.ok) setTrades(await res.json());
    } catch {}
  }, []);

  useEffect(() => { fetchPortfolio(); fetchTrades(); }, [fetchPortfolio, fetchTrades]);

  const showSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 5000);
  };

  // ── Add position manually ──────────────────────────────────────────────────
  const addManualPosition = async () => {
    setFormError('');
    const symbol   = manualForm.symbol.toUpperCase().trim();
    const quantity = parseInt(manualForm.quantity);
    const avg_cost = parseFloat(manualForm.avg_cost);

    if (!symbol)              return setFormError('Enter a stock symbol');
    if (!quantity || quantity <= 0) return setFormError('Enter valid quantity');
    if (!avg_cost || avg_cost <= 0) return setFormError('Enter valid average buy price');

    setTradeLoading(true);
    try {
      const res = await fetch(`${API}/api/portfolio/add-position`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, quantity, avg_cost, notes: manualForm.notes }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.detail || 'Failed to add position');
      } else {
        showSuccess(data.message);
        setManualForm({ symbol: '', quantity: '', avg_cost: '', notes: '' });
        setShowAddManual(false);
        await fetchPortfolio();
        await fetchTrades();
      }
    } catch { setFormError('Network error — is backend running?'); }
    finally { setTradeLoading(false); }
  };

  // ── CSV Import ─────────────────────────────────────────────────────────────
  const handleCSVUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportLoading(true);
    setImportResult(null);
    setFormError('');

    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await fetch(`${API}/api/portfolio/import-csv?broker=${selectedBroker}`, {
        method: 'POST',
        body:   formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.detail || 'CSV import failed');
      } else {
        setImportResult(data);
        showSuccess(data.message);
        await fetchPortfolio();
        await fetchTrades();
      }
    } catch { setFormError('Network error — is backend running?'); }
    finally {
      setImportLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // ── Remove position ────────────────────────────────────────────────────────
  const removePosition = async (symbol: string) => {
    if (!confirm(`Remove ${symbol} from portfolio? (No sell trade recorded)`)) return;
    try {
      const res = await fetch(`${API}/api/portfolio/position/${symbol}`, { method: 'DELETE' });
      if (res.ok) {
        showSuccess(`${symbol} removed from portfolio`);
        await fetchPortfolio();
      }
    } catch {}
  };

  // ── Reset ──────────────────────────────────────────────────────────────────
  const resetPortfolio = async () => {
    try {
      const res = await fetch(`${API}/api/portfolio/reset`, { method: 'POST' });
      if (res.ok) {
        setShowReset(false);
        showSuccess('Portfolio reset to ₹5,00,000 paper balance');
        await fetchPortfolio();
        await fetchTrades();
      }
    } catch {}
  };

  // ── Derived data ───────────────────────────────────────────────────────────
  const pieData = (portfolio?.positions || []).reduce((acc: any[], pos: any) => {
    const ex = acc.find(a => a.name === (pos.sector || 'Unknown'));
    if (ex) ex.value += pos.current_value;
    else acc.push({ name: pos.sector || 'Unknown', value: pos.current_value });
    return acc;
  }, []);

  const growthData = generateOHLCV(30, Math.max(portfolio?.total_invested || 500000, 100000));

  return (
    <div className="space-y-5">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="fade-in flex items-start justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Wallet size={16} className="text-accent-blue" />
            <span className="text-text-muted text-xs uppercase tracking-wider">Portfolio Tracker</span>
          </div>
          <h1 className="font-display font-bold text-2xl text-text-primary">My Portfolio</h1>
          <p className="text-text-secondary text-sm">Import from Groww · Zerodha · Upstox · or add manually</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={fetchPortfolio} className="btn btn-ghost text-xs flex items-center gap-1.5">
            <RefreshCw size={12} /> Refresh
          </button>
          <button onClick={() => setShowReset(true)}
            className="btn btn-ghost text-xs flex items-center gap-1.5 text-bear border-bear/30 hover:bg-bear/10">
            <RotateCcw size={12} /> Reset
          </button>
          <button onClick={() => { setShowImportCSV(v => !v); setShowAddManual(false); setFormError(''); setImportResult(null); }}
            className="btn btn-ghost text-xs flex items-center gap-1.5 border-accent-cyan/30 text-accent-cyan hover:bg-accent-cyan/10">
            <Upload size={12} /> Import CSV
          </button>
          <button onClick={() => { setShowAddManual(v => !v); setShowImportCSV(false); setFormError(''); }}
            className="btn btn-primary text-xs flex items-center gap-1.5">
            <Plus size={12} /> Add Stock
          </button>
        </div>
      </div>

      {/* ── Success banner ─────────────────────────────────────────────────── */}
      {successMsg && (
        <div className="fade-in flex items-center gap-2 p-3 rounded-lg bg-bull/10 border border-bull/25 text-sm text-bull">
          <CheckCircle size={14} /> {successMsg}
        </div>
      )}

      {/* ── Reset confirm ───────────────────────────────────────────────────── */}
      {showReset && (
        <Card className="fade-in border-bear/20">
          <div className="flex items-start gap-3">
            <AlertCircle size={18} className="text-bear flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-text-primary mb-1">Reset Portfolio?</p>
              <p className="text-xs text-text-muted mb-3">
                Clears all positions and trade history. Paper balance resets to ₹5,00,000.
                Your real Groww holdings are not affected — only ARGUS data.
              </p>
              <div className="flex gap-2">
                <button onClick={resetPortfolio} className="btn btn-sell text-xs">Yes, Reset</button>
                <button onClick={() => setShowReset(false)} className="btn btn-ghost text-xs">Cancel</button>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* ── CSV Import Panel ────────────────────────────────────────────────── */}
      {showImportCSV && (
        <Card className="fade-in border-accent-cyan/20">
          <div className="flex items-center justify-between mb-4">
            <SectionHeader title="Import from Broker CSV" subtitle="Supports Groww · Zerodha · Upstox" />
            <button onClick={() => { setShowImportCSV(false); setImportResult(null); setFormError(''); }}
              className="text-text-muted hover:text-text-primary"><X size={16} /></button>
          </div>

          {/* How to export */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            {[
              {
                broker: 'groww',
                label: 'Groww',
                color: 'text-accent-green',
                bg: 'bg-accent-green/10 border-accent-green/20',
                steps: ['Open Groww App', 'Go to Portfolio tab', 'Tap ⋮ → Download Statement', 'Select Holdings → Download CSV'],
              },
              {
                broker: 'zerodha',
                label: 'Zerodha Kite',
                color: 'text-accent-blue',
                bg: 'bg-accent-blue/10 border-accent-blue/20',
                steps: ['Go to console.zerodha.com', 'Portfolio → Holdings', 'Click Download icon', 'Select CSV format'],
              },
              {
                broker: 'upstox',
                label: 'Upstox',
                color: 'text-accent-purple',
                bg: 'bg-accent-purple/10 border-accent-purple/20',
                steps: ['Open Upstox App', 'Go to Portfolio', 'Click Export button', 'Download as CSV'],
              },
            ].map(({ broker, label, color, bg, steps }) => (
              <button key={broker} onClick={() => setSelectedBroker(broker)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  selectedBroker === broker ? bg : 'bg-bg-secondary border-border-subtle'
                }`}>
                <p className={`font-semibold text-sm mb-2 ${selectedBroker === broker ? color : 'text-text-secondary'}`}>
                  {label}
                </p>
                <ol className="space-y-1">
                  {steps.map((s, i) => (
                    <li key={i} className="text-[11px] text-text-muted flex items-start gap-1.5">
                      <span className="text-text-muted font-mono">{i+1}.</span> {s}
                    </li>
                  ))}
                </ol>
              </button>
            ))}
          </div>

          {/* Upload button */}
          <div className="flex items-center gap-3">
            <input ref={fileInputRef} type="file" accept=".csv" onChange={handleCSVUpload} className="hidden" />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={importLoading}
              className="btn btn-primary text-xs flex items-center gap-2 disabled:opacity-50">
              {importLoading ? (
                <><span className="animate-spin">↻</span> Importing...</>
              ) : (
                <><Upload size={12} /> Upload {selectedBroker.charAt(0).toUpperCase() + selectedBroker.slice(1)} CSV</>
              )}
            </button>
            <p className="text-[11px] text-text-muted">
              Selected: <span className="font-semibold capitalize">{selectedBroker}</span> · Only .csv files
            </p>
          </div>

          {/* Import result */}
          {importResult && (
            <div className="mt-4 p-3 rounded-lg bg-bull/8 border border-bull/20">
              <div className="flex items-center gap-2 mb-2">
                <CheckCircle size={14} className="bull" />
                <p className="text-sm font-semibold text-bull">Import Complete</p>
              </div>
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="text-center p-2 rounded bg-bg-secondary">
                  <p className="font-mono font-bold text-xl text-bull">{importResult.imported}</p>
                  <p className="text-text-muted">Imported</p>
                </div>
                <div className="text-center p-2 rounded bg-bg-secondary">
                  <p className="font-mono font-bold text-xl text-accent-amber">{importResult.skipped}</p>
                  <p className="text-text-muted">Skipped</p>
                </div>
                <div className="text-center p-2 rounded bg-bg-secondary">
                  <p className="font-mono font-bold text-xl text-text-primary">{importResult.total}</p>
                  <p className="text-text-muted">Total</p>
                </div>
              </div>
              {importResult.errors?.length > 0 && (
                <div className="mt-2">
                  <p className="text-[11px] text-text-muted font-semibold mb-1">Skipped symbols:</p>
                  {importResult.errors.map((e: string, i: number) => (
                    <p key={i} className="text-[11px] text-bear">{e}</p>
                  ))}
                </div>
              )}
            </div>
          )}

          {formError && (
            <div className="mt-3 flex items-start gap-2 p-3 rounded-lg bg-bear/8 border border-bear/20">
              <AlertCircle size={13} className="text-bear flex-shrink-0 mt-0.5" />
              <p className="text-xs text-bear">{formError}</p>
            </div>
          )}

          {/* Info note */}
          <div className="mt-4 flex items-start gap-2 p-3 rounded-lg bg-accent-blue/8 border border-accent-blue/20">
            <Info size={13} className="text-accent-blue flex-shrink-0 mt-0.5" />
            <p className="text-[11px] text-text-muted">
              Your broker login credentials are never required or stored. We only read the CSV file you export.
              All data stays on your local machine.
            </p>
          </div>
        </Card>
      )}

      {/* ── Add Stock Manually ──────────────────────────────────────────────── */}
      {showAddManual && (
        <Card className="fade-in border-accent-blue/20">
          <div className="flex items-center justify-between mb-4">
            <SectionHeader title="Add Stock Manually"
              subtitle="Enter your Groww holding details" />
            <button onClick={() => { setShowAddManual(false); setFormError(''); }}
              className="text-text-muted hover:text-text-primary"><X size={16} /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">NSE Symbol *</label>
              <input type="text" value={manualForm.symbol}
                onChange={e => setManualForm(f => ({ ...f, symbol: e.target.value.toUpperCase() }))}
                placeholder="e.g. RELIANCE" className="input-base w-full px-3 py-2 text-sm" />
              <p className="text-[10px] text-text-muted mt-1">Use NSE symbol, not company name</p>
            </div>
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Quantity *</label>
              <input type="number" value={manualForm.quantity} min="1"
                onChange={e => setManualForm(f => ({ ...f, quantity: e.target.value }))}
                placeholder="e.g. 10" className="input-base w-full px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Avg Buy Price ₹ *</label>
              <input type="number" value={manualForm.avg_cost} min="0.01" step="0.01"
                onChange={e => setManualForm(f => ({ ...f, avg_cost: e.target.value }))}
                placeholder="e.g. 2410.50"
                className="input-base w-full px-3 py-2 text-sm" />
              <p className="text-[10px] text-text-muted mt-1">Check in Groww → Stock detail</p>
            </div>
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Notes (optional)</label>
              <input type="text" value={manualForm.notes}
                onChange={e => setManualForm(f => ({ ...f, notes: e.target.value }))}
                placeholder="e.g. Long term hold" className="input-base w-full px-3 py-2 text-sm" />
            </div>
          </div>

          {/* Live preview */}
          {manualForm.symbol && manualForm.quantity && manualForm.avg_cost && (() => {
            const qty   = parseInt(manualForm.quantity) || 0;
            const cost  = parseFloat(manualForm.avg_cost) || 0;
            const total = qty * cost;
            const lp    = livePrices[manualForm.symbol.toUpperCase()];
            const currVal = lp ? lp.price * qty : 0;
            const pnl     = currVal - total;
            return (
              <div className="mt-3 p-3 rounded-lg bg-bg-secondary border border-border-subtle font-mono text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div><p className="text-text-muted">Invested</p><p className="text-text-primary font-semibold">₹{total.toLocaleString('en-IN')}</p></div>
                  {lp && <>
                    <div><p className="text-text-muted">Current LTP</p><p className="text-text-primary font-semibold">₹{lp.price.toLocaleString('en-IN')}</p></div>
                    <div><p className="text-text-muted">Current Value</p><p className="text-text-primary font-semibold">₹{currVal.toLocaleString('en-IN')}</p></div>
                    <div><p className="text-text-muted">Unrealised P&L</p>
                      <p className={`font-semibold ${pnl >= 0 ? 'bull' : 'bear'}`}>
                        {pnl >= 0 ? '+' : ''}₹{pnl.toFixed(0)}
                      </p>
                    </div>
                  </>}
                </div>
              </div>
            );
          })()}

          {formError && (
            <div className="mt-3 flex items-start gap-2 p-3 rounded-lg bg-bear/8 border border-bear/20">
              <AlertCircle size={13} className="text-bear flex-shrink-0 mt-0.5" />
              <p className="text-xs text-bear">{formError}</p>
            </div>
          )}

          <div className="flex gap-2 mt-4">
            <button onClick={addManualPosition} disabled={tradeLoading}
              className="btn btn-buy text-xs disabled:opacity-50">
              {tradeLoading ? 'Adding...' : '+ Add to Portfolio'}
            </button>
            <button onClick={() => { setShowAddManual(false); setFormError(''); }} className="btn btn-ghost text-xs">
              Cancel
            </button>
          </div>
        </Card>
      )}

      {/* ── Metric Cards ────────────────────────────────────────────────────── */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1,2,3,4].map(i => <Skeleton key={i} className="h-28" />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 fade-in fade-in-1">
          <MetricCard title="Portfolio Value"
            value={`₹${((portfolio?.current_value || 0) / 100000).toFixed(2)}L`}
            change={portfolio?.total_invested ? { value: Math.abs(portfolio.total_pnl_percent), isPositive: (portfolio.total_pnl || 0) >= 0 } : undefined}
            icon={<Wallet size={15} />} mono={false} highlight />
          <MetricCard title="Total P&L"
            value={`${(portfolio?.total_pnl || 0) >= 0 ? '+' : ''}₹${(Math.abs(portfolio?.total_pnl || 0) / 1000).toFixed(1)}K`}
            change={portfolio?.total_invested ? { value: Math.abs(portfolio.total_pnl_percent), isPositive: (portfolio.total_pnl || 0) >= 0 } : undefined}
            icon={(portfolio?.total_pnl || 0) >= 0 ? <TrendingUp size={15} /> : <TrendingDown size={15} />}
            mono={false} />
          <MetricCard title="Today's P&L"
            value={`${(portfolio?.day_pnl || 0) >= 0 ? '+' : ''}₹${(Math.abs(portfolio?.day_pnl || 0) / 1000).toFixed(1)}K`}
            change={{ value: Math.abs(portfolio?.day_pnl_percent || 0), isPositive: (portfolio?.day_pnl || 0) >= 0 }}
            icon={<BarChart3 size={15} />} mono={false} />
          <MetricCard title="Holdings"
            value={`${portfolio?.positions_count || 0} stocks`}
            icon={<PieChart size={15} />} mono={false} />
        </div>
      )}

      {/* ── Chart + Allocation ──────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 fade-in fade-in-2">
        <div className="xl:col-span-2">
          <Card>
            <SectionHeader title="Portfolio Growth" subtitle="30-day performance simulation" />
            <PriceAreaChart data={growthData} height={200} dataKey="close" color="#3b82f6" />
          </Card>
        </div>
        <Card>
          <SectionHeader title="Sector Allocation" />
          {pieData.length > 0 ? (
            <>
              <ResponsiveContainer width="100%" height={160}>
                <RePie>
                  <Pie data={pieData} cx="50%" cy="50%" innerRadius={45} outerRadius={72} paddingAngle={3} dataKey="value">
                    {pieData.map((_: any, i: number) => <Cell key={i} fill={SECTOR_COLORS[i % SECTOR_COLORS.length]} />)}
                  </Pie>
                  <Tooltip contentStyle={{ background:'#111826', border:'1px solid rgba(255,255,255,0.06)', borderRadius:10, fontSize:12 }}
                    formatter={(v: number) => [`₹${(v/1000).toFixed(1)}K`, '']} />
                </RePie>
              </ResponsiveContainer>
              <div className="space-y-1 mt-2 max-h-32 overflow-y-auto">
                {pieData.map(({ name, value }: any, i: number) => (
                  <div key={name} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: SECTOR_COLORS[i % SECTOR_COLORS.length] }} />
                      <span className="text-text-secondary truncate">{name}</span>
                    </div>
                    <span className="font-mono text-text-primary ml-2">
                      {portfolio?.current_value ? ((value / portfolio.current_value) * 100).toFixed(1) : 0}%
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center h-44 text-text-muted">
              <PieChart size={28} className="mb-3 opacity-20" />
              <p className="text-sm">No positions yet</p>
              <p className="text-xs mt-1">Import CSV or add manually</p>
            </div>
          )}
        </Card>
      </div>

      {/* ── Holdings Table ──────────────────────────────────────────────────── */}
      <Card className="fade-in fade-in-3">
        <SectionHeader
          title={tab === 'History' ? `Trade History (${trades.length})` : `Holdings (${portfolio?.positions_count || 0})`}
          subtitle={tab === 'Positions' ? 'Live P&L from real NSE prices' : tab === 'P&L' ? 'Detailed profit & loss breakdown' : 'All recorded transactions'}
          action={<Tabs tabs={['Positions', 'P&L', 'History']} active={tab} onChange={setTab} />}
        />

        {loading ? (
          <div className="space-y-2">{[1,2,3,4].map(i => <Skeleton key={i} className="h-14" />)}</div>
        ) : tab === 'History' ? (
          trades.length === 0 ? (
            <div className="flex flex-col items-center py-10 text-text-muted">
              <FileText size={28} className="mb-3 opacity-20" />
              <p className="text-sm">No transactions yet</p>
              <p className="text-xs mt-1">Add a stock or import CSV to get started</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Type</th><th>Symbol</th><th>Qty</th>
                    <th>Price</th><th>Total</th><th>Source</th><th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {trades.map((t: any) => (
                    <tr key={t.id}>
                      <td><Badge variant={t.trade_type === 'BUY' ? 'buy' : 'sell'}>{t.trade_type}</Badge></td>
                      <td className="font-semibold text-text-primary">{t.symbol}</td>
                      <td className="font-mono">{t.quantity}</td>
                      <td className="font-mono">₹{t.price.toLocaleString('en-IN')}</td>
                      <td className="font-mono">₹{t.total_value.toLocaleString('en-IN')}</td>
                      <td><Badge variant="neutral">{t.source}</Badge></td>
                      <td className="text-text-muted text-xs font-mono">
                        {new Date(t.created_at).toLocaleString('en-IN', { day:'2-digit', month:'short', year:'2-digit', hour:'2-digit', minute:'2-digit' })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (portfolio?.positions?.length || 0) === 0 ? (
          <div className="flex flex-col items-center py-12 text-text-muted">
            <Wallet size={32} className="mb-3 opacity-20" />
            <p className="text-sm font-medium">No holdings added yet</p>
            <p className="text-xs mt-1 mb-4">Import your Groww CSV or add stocks manually</p>
            <div className="flex gap-2">
              <button onClick={() => { setShowImportCSV(true); setShowAddManual(false); }}
                className="btn btn-ghost text-xs flex items-center gap-1.5 border-accent-cyan/30 text-accent-cyan">
                <Upload size={11} /> Import CSV
              </button>
              <button onClick={() => { setShowAddManual(true); setShowImportCSV(false); }}
                className="btn btn-primary text-xs flex items-center gap-1.5">
                <Plus size={11} /> Add Manually
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  {tab === 'Positions' ? (
                    <tr>
                      <th>Stock</th><th>Qty</th><th>Avg Cost</th><th>LTP</th>
                      <th>Invested</th><th>Value</th><th>P&L</th><th>P&L %</th><th>Source</th><th></th>
                    </tr>
                  ) : (
                    <tr>
                      <th>Stock</th><th>Invested</th><th>Current Value</th>
                      <th>Unrealised P&L</th><th>P&L %</th><th>Day Change</th><th>Day P&L</th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {portfolio?.positions.map((pos: any) => (
                    tab === 'Positions' ? (
                      <tr key={pos.symbol}>
                        <td>
                          <p className="font-semibold text-text-primary">{pos.symbol}</p>
                          <p className="text-[10px] text-text-muted">{pos.sector}</p>
                        </td>
                        <td className="font-mono">{pos.quantity}</td>
                        <td className="font-mono">₹{pos.avg_cost.toLocaleString('en-IN')}</td>
                        <td className="font-mono">₹{pos.current_price.toLocaleString('en-IN')}</td>
                        <td className="font-mono">₹{(pos.invested/1000).toFixed(1)}K</td>
                        <td className="font-mono">₹{(pos.current_value/1000).toFixed(1)}K</td>
                        <td className={`font-mono font-semibold ${pos.pnl >= 0 ? 'bull' : 'bear'}`}>
                          {pos.pnl >= 0 ? '+' : ''}₹{(pos.pnl/1000).toFixed(1)}K
                        </td>
                        <td><Badge variant={pos.pnl_percent >= 0 ? 'buy' : 'sell'}>
                          {pos.pnl_percent >= 0 ? '+' : ''}{pos.pnl_percent.toFixed(2)}%
                        </Badge></td>
                        <td><Badge variant="neutral">{pos.source}</Badge></td>
                        <td>
                          <button onClick={() => removePosition(pos.symbol)}
                            className="p-1.5 text-text-muted hover:text-bear hover:bg-bear/10 rounded-md transition-colors"
                            title="Remove from portfolio">
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ) : (
                      <tr key={pos.symbol}>
                        <td>
                          <p className="font-semibold text-text-primary">{pos.symbol}</p>
                          <p className="text-[10px] text-text-muted">{pos.name}</p>
                        </td>
                        <td className="font-mono">₹{(pos.invested/1000).toFixed(1)}K</td>
                        <td className="font-mono">₹{(pos.current_value/1000).toFixed(1)}K</td>
                        <td className={`font-mono font-semibold ${pos.pnl >= 0 ? 'bull' : 'bear'}`}>
                          {pos.pnl >= 0 ? '+' : ''}₹{(pos.pnl/1000).toFixed(1)}K
                        </td>
                        <td><Badge variant={pos.pnl_percent >= 0 ? 'buy' : 'sell'}>
                          {pos.pnl_percent >= 0 ? '+' : ''}{pos.pnl_percent.toFixed(2)}%
                        </Badge></td>
                        <td className={`font-mono text-xs ${pos.change_percent >= 0 ? 'bull' : 'bear'}`}>
                          {pos.change_percent >= 0 ? '+' : ''}{pos.change_percent.toFixed(2)}%
                        </td>
                        <td className={`font-mono text-xs ${pos.day_pnl >= 0 ? 'bull' : 'bear'}`}>
                          {pos.day_pnl >= 0 ? '+' : ''}₹{pos.day_pnl.toFixed(0)}
                        </td>
                      </tr>
                    )
                  ))}
                </tbody>
              </table>
            </div>

            {/* Summary footer */}
            <div className="flex items-center justify-between mt-4 pt-4 border-t border-border-subtle text-xs font-mono flex-wrap gap-2">
              <span className="text-text-muted">{portfolio?.positions_count} stocks</span>
              <span className="text-text-muted">Invested: ₹{((portfolio?.total_invested||0)/1000).toFixed(1)}K</span>
              <span className="text-text-muted">Value: ₹{((portfolio?.current_value||0)/1000).toFixed(1)}K</span>
              <span className={`font-semibold ${(portfolio?.total_pnl||0) >= 0 ? 'bull' : 'bear'}`}>
                Total P&L: {(portfolio?.total_pnl||0) >= 0 ? '+' : ''}₹{((portfolio?.total_pnl||0)/1000).toFixed(1)}K
                ({(portfolio?.total_pnl_percent||0).toFixed(2)}%)
              </span>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
