'use client';

import { useState, useEffect, useCallback } from 'react';
import { Bell, Plus, Trash2, CheckCircle, AlertCircle, X, RefreshCw, ToggleLeft, ToggleRight } from 'lucide-react';
import { Card, SectionHeader, Badge, Tabs } from '@/components/ui';
import { useWatchlist, useLivePrices } from '@/lib/hooks';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

const ALERT_TYPES = [
  { value: 'PRICE_ABOVE',    label: 'Price Above',          unit: '₹',  placeholder: '2900' },
  { value: 'PRICE_BELOW',    label: 'Price Below',          unit: '₹',  placeholder: '1200' },
  { value: 'RSI_OVERBOUGHT', label: 'RSI Overbought',       unit: '',   placeholder: '70' },
  { value: 'RSI_OVERSOLD',   label: 'RSI Oversold',         unit: '',   placeholder: '30' },
  { value: 'VOLUME_SURGE',   label: 'Volume Surge (Nx avg)',unit: 'x',  placeholder: '3' },
  { value: 'EMA200_CROSS_ABOVE', label: 'Crosses Above 200 EMA', unit: '', placeholder: '0' },
  { value: 'BREAKOUT',       label: '20-day Breakout',      unit: '',   placeholder: '0' },
  { value: 'BREAKDOWN',      label: '20-day Breakdown',     unit: '',   placeholder: '0' },
];

export default function AlertsCenter() {
  const [tab,        setTab]        = useState('Active');
  const [alerts,     setAlerts]     = useState<any[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [showForm,   setShowForm]   = useState(false);
  const [formError,  setFormError]  = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [form,       setForm]       = useState({
    symbol: '', alert_type: 'PRICE_ABOVE', value: ''
  });
  const [prefs, setPrefs] = useState({ priceAlerts: true, rsiAlerts: true, volumeAlerts: true });

  const { data: watchlist } = useWatchlist();
  const watchSymbols        = watchlist?.map(s => s.symbol) || [];
  const livePrices          = useLivePrices(watchSymbols);

  // ── Fetch alerts ───────────────────────────────────────────────────────────
  const fetchAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/alerts/`);
      if (res.ok) setAlerts(await res.json());
    } catch {}
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchAlerts(); }, [fetchAlerts]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('argus_alert_preferences');
      if (raw) setPrefs((current) => ({ ...current, ...JSON.parse(raw) }));
    } catch {}
  }, []);

  // Auto-refresh every 30 seconds to see newly triggered alerts
  useEffect(() => {
    const interval = setInterval(fetchAlerts, 30000);
    return () => clearInterval(interval);
  }, [fetchAlerts]);

  // ── Create alert ───────────────────────────────────────────────────────────
  const createAlert = async () => {
    setFormError('');
    const { symbol, alert_type, value } = form;

    if (!symbol)    return setFormError('Select a stock');
    if (alert_type.startsWith('PRICE') && !prefs.priceAlerts) return setFormError('Price alerts are disabled in Settings');
    if (alert_type.startsWith('RSI') && !prefs.rsiAlerts) return setFormError('RSI alerts are disabled in Settings');
    if (alert_type === 'VOLUME_SURGE' && !prefs.volumeAlerts) return setFormError('Volume alerts are disabled in Settings');
    const needsValue = !['BREAKOUT', 'BREAKDOWN', 'EMA200_CROSS_ABOVE'].includes(alert_type);
    if (needsValue && (!value || parseFloat(value) <= 0)) {
      return setFormError('Enter a valid threshold value');
    }

    try {
      const res = await fetch(`${API}/api/alerts/`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol:     symbol.toUpperCase(),
          alert_type,
          value:      parseFloat(value) || 1,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.detail || 'Failed to create alert');
      } else {
        setSuccessMsg(data.message);
        setTimeout(() => setSuccessMsg(''), 4000);
        setForm({ symbol: '', alert_type: 'PRICE_ABOVE', value: '' });
        setShowForm(false);
        fetchAlerts();
      }
    } catch {
      setFormError('Network error — is backend running?');
    }
  };

  const createQuickAlert = async (symbol: string, price: number) => {
    setFormError('');
    if (!prefs.priceAlerts) return setFormError('Price alerts are disabled in Settings');
    const target = Number((price * 1.02).toFixed(2));
    try {
      const res = await fetch(`${API}/api/alerts/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, alert_type: 'PRICE_ABOVE', value: target }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to create alert');
      setSuccessMsg(`Quick alert created: ${symbol} above Rs ${target.toLocaleString('en-IN')}`);
      setTimeout(() => setSuccessMsg(''), 4000);
      fetchAlerts();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Quick alert failed');
    }
  };

  // ── Delete alert ───────────────────────────────────────────────────────────
  const deleteAlert = async (id: string) => {
    try {
      await fetch(`${API}/api/alerts/${id}`, { method: 'DELETE' });
      setAlerts(prev => prev.filter(a => a.id !== id));
    } catch {}
  };

  // ── Toggle alert ───────────────────────────────────────────────────────────
  const toggleAlert = async (id: string) => {
    try {
      const res = await fetch(`${API}/api/alerts/${id}/toggle`, { method: 'PUT' });
      if (res.ok) {
        const data = await res.json();
        setAlerts(prev => prev.map(a => a.id === id ? { ...a, is_active: data.is_active } : a));
      }
    } catch {}
  };

  // ── Clear triggered ────────────────────────────────────────────────────────
  const clearTriggered = async () => {
    try {
      await fetch(`${API}/api/alerts/`, { method: 'DELETE' });
      fetchAlerts();
    } catch {}
  };

  // ── Filter alerts by tab ───────────────────────────────────────────────────
  const filteredAlerts = alerts.filter(a =>
    tab === 'Active'    ? a.is_active && !a.triggered_at :
    tab === 'Triggered' ? !!a.triggered_at :
    !a.is_active && !a.triggered_at
  );

  const activeCount    = alerts.filter(a => a.is_active && !a.triggered_at).length;
  const triggeredCount = alerts.filter(a => !!a.triggered_at).length;

  // ── Selected alert type details ────────────────────────────────────────────
  const selectedType = ALERT_TYPES.find(t => t.value === form.alert_type);
  const needsValue   = !['BREAKOUT', 'BREAKDOWN', 'EMA200_CROSS_ABOVE'].includes(form.alert_type);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="fade-in flex items-start justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Bell size={16} className="text-accent-amber" />
            <span className="text-text-muted text-xs uppercase tracking-wider">Smart Alerts Engine</span>
          </div>
          <h1 className="font-display font-bold text-2xl text-text-primary">Alerts Center</h1>
          <p className="text-text-secondary text-sm">Backend checks every 60s · Saved in database · Auto-triggers on condition</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchAlerts} className="btn btn-ghost text-xs flex items-center gap-1.5">
            <RefreshCw size={12} /> Refresh
          </button>
          {triggeredCount > 0 && (
            <button onClick={clearTriggered} className="btn btn-ghost text-xs text-bear border-bear/30 hover:bg-bear/10">
              Clear Triggered
            </button>
          )}
          <button onClick={() => { setShowForm(v => !v); setFormError(''); }}
            className="btn btn-primary text-xs flex items-center gap-1.5">
            <Plus size={12} /> New Alert
          </button>
        </div>
      </div>

      {/* Success */}
      {successMsg && (
        <div className="fade-in p-3 rounded-lg bg-bull/10 border border-bull/25 text-sm text-bull font-medium">
          ✅ {successMsg}
        </div>
      )}

      {/* Create form */}
      {showForm && (
        <Card className="fade-in border-accent-amber/20">
          <div className="flex items-center justify-between mb-4">
            <SectionHeader title="Create New Alert" subtitle="Backend checks price every 60 seconds" />
            <button onClick={() => { setShowForm(false); setFormError(''); }}
              className="text-text-muted hover:text-text-primary"><X size={16} /></button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Stock *</label>
              <select value={form.symbol} onChange={e => setForm(f => ({ ...f, symbol: e.target.value }))}
                className="input-base w-full px-3 py-2 text-sm">
                <option value="">Select stock...</option>
                {watchlist?.filter(s => !s.symbol.startsWith('^')).map(s => (
                  <option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Alert Type *</label>
              <select value={form.alert_type} onChange={e => setForm(f => ({ ...f, alert_type: e.target.value, value: '' }))}
                className="input-base w-full px-3 py-2 text-sm">
                {ALERT_TYPES.map(t => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>

            {needsValue && (
              <div>
                <label className="text-[11px] text-text-muted mb-1 block">
                  Threshold {selectedType?.unit && `(${selectedType.unit})`} *
                </label>
                <input type="number" value={form.value} min="0.01" step="0.01"
                  onChange={e => setForm(f => ({ ...f, value: e.target.value }))}
                  placeholder={selectedType?.placeholder || '0'}
                  className="input-base w-full px-3 py-2 text-sm" />
              </div>
            )}
          </div>

          {/* Live price helper */}
          {form.symbol && livePrices[form.symbol] && (
            <div className="mt-3 p-2 rounded-lg bg-bg-secondary border border-border-subtle text-xs font-mono">
              <span className="text-text-muted">Current {form.symbol}: </span>
              <span className="text-text-primary font-semibold">₹{livePrices[form.symbol].price.toLocaleString('en-IN')}</span>
              <span className={`ml-3 ${livePrices[form.symbol].changePercent >= 0 ? 'bull' : 'bear'}`}>
                {livePrices[form.symbol].changePercent >= 0 ? '+' : ''}{livePrices[form.symbol].changePercent.toFixed(2)}%
              </span>
            </div>
          )}

          {formError && <p className="text-xs text-bear mt-2">{formError}</p>}

          <div className="flex gap-2 mt-4">
            <button onClick={createAlert} className="btn btn-primary text-xs">Create Alert</button>
            <button onClick={() => { setShowForm(false); setFormError(''); }} className="btn btn-ghost text-xs">Cancel</button>
          </div>
        </Card>
      )}

      {/* Stats cards */}
      <div className="grid grid-cols-3 gap-3 fade-in fade-in-1">
        {[
          { label: 'Active Alerts',   value: activeCount,    color: 'text-accent-blue' },
          { label: 'Triggered Today', value: triggeredCount, color: 'bull' },
          { label: 'Total Created',   value: alerts.length,  color: 'text-text-primary' },
        ].map(({ label, value, color }) => (
          <Card key={label} className="p-4 text-center">
            <p className={`font-mono text-3xl font-bold ${color}`}>{value}</p>
            <p className="text-text-muted text-xs mt-1">{label}</p>
          </Card>
        ))}
      </div>

      {/* Alerts list */}
      <Card className="fade-in fade-in-2">
        <SectionHeader title="Your Alerts"
          action={
            <div className="flex items-center gap-2">
              <p className="text-[10px] text-text-muted">Auto-checks every 60s</p>
              <Tabs tabs={['Active', 'Triggered', 'Paused']} active={tab} onChange={setTab} />
            </div>
          }
        />

        {loading ? (
          <div className="space-y-2">
            {[1,2,3].map(i => <div key={i} className="skeleton h-16 rounded-lg" />)}
          </div>
        ) : filteredAlerts.length === 0 ? (
          <div className="flex flex-col items-center py-12 text-text-muted">
            <Bell size={32} className="mb-3 opacity-20" />
            <p className="text-sm">No {tab.toLowerCase()} alerts</p>
            <p className="text-xs mt-1">
              {tab === 'Active' ? 'Click "New Alert" to create one' : `No ${tab.toLowerCase()} alerts found`}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredAlerts.map((alert: any) => {
              const lp          = livePrices[alert.symbol];
              const isTriggered = !!alert.triggered_at;
              const isPaused    = !alert.is_active && !alert.triggered_at;
              return (
                <div key={alert.id} className={`flex items-center justify-between p-3 rounded-lg border ${
                  isTriggered ? 'bg-bull/5 border-bull/20' :
                  isPaused    ? 'bg-bg-secondary border-border-subtle opacity-60' :
                  'bg-bg-secondary border-border-subtle'
                }`}>
                  <div className="flex items-center gap-3 min-w-0">
                    {isTriggered
                      ? <CheckCircle size={16} className="bull flex-shrink-0" />
                      : isPaused
                      ? <Bell size={16} className="text-text-muted flex-shrink-0" />
                      : <AlertCircle size={16} className="text-accent-amber flex-shrink-0" />
                    }
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-text-primary">{alert.symbol}</span>
                        <Badge variant="neutral">{ALERT_TYPES.find(t => t.value === alert.alert_type)?.label || alert.alert_type}</Badge>
                        {isTriggered && <Badge variant="buy">✓ Triggered</Badge>}
                        {isPaused    && <Badge variant="neutral">Paused</Badge>}
                      </div>
                      <p className="text-[11px] text-text-muted mt-0.5 truncate">
                        {alert.condition}
                        {lp && ` · Current: ₹${lp.price.toLocaleString('en-IN')}`}
                        {isTriggered && alert.trigger_price &&
                          ` · Trigger Price: Rs ${Number(alert.trigger_price).toLocaleString('en-IN')}`}
                        {isTriggered && alert.triggered_at &&
                          ` · Triggered: ${new Date(alert.triggered_at).toLocaleString('en-IN')}`}
                      </p>
                      {isTriggered && alert.trigger_message && (
                        <p className="mt-1 text-[11px] text-bull">{alert.trigger_message}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 flex-shrink-0 ml-2">
                    {/* Toggle pause/resume */}
                    {!isTriggered && (
                      <button onClick={() => toggleAlert(alert.id)}
                        className="p-1.5 text-text-muted hover:text-accent-blue transition-colors"
                        title={alert.is_active ? 'Pause alert' : 'Resume alert'}>
                        {alert.is_active ? <ToggleRight size={16} className="text-accent-blue" /> : <ToggleLeft size={16} />}
                      </button>
                    )}
                    <button onClick={() => deleteAlert(alert.id)}
                      className="p-1.5 text-text-muted hover:text-bear hover:bg-bear/10 rounded-md transition-colors">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Live Price Monitor */}
      <Card className="fade-in fade-in-3">
        <SectionHeader title="Live Price Monitor" subtitle="All watchlist stocks with active alert counts" />
        {watchlist?.filter(s => !s.symbol.startsWith('^')).length === 0 ? (
          <p className="text-xs text-text-muted text-center py-6">
            Add stocks to your watchlist from the Dashboard to monitor prices here
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>LTP</th>
                  <th>Change</th>
                  <th>Change %</th>
                  <th>Volume</th>
                  <th>Active Alerts</th>
                  <th>Quick Alert</th>
                </tr>
              </thead>
              <tbody>
                {watchlist?.filter(s => !s.symbol.startsWith('^')).map((s: any) => {
                  const lp          = livePrices[s.symbol];
                  const price       = lp?.price ?? s.price;
                  const chg         = lp?.change ?? s.change;
                  const chgPct      = lp?.changePercent ?? s.changePercent;
                  const volume      = lp?.volume ?? s.volume;
                  const alertCount  = alerts.filter(a => a.symbol === s.symbol && a.is_active).length;
                  return (
                    <tr key={s.symbol}>
                      <td>
                        <p className="font-semibold text-text-primary">{s.symbol}</p>
                        <p className="text-[10px] text-text-muted truncate max-w-[120px]">{s.name}</p>
                      </td>
                      <td className="font-mono">₹{price.toLocaleString('en-IN')}</td>
                      <td className={`font-mono ${chg >= 0 ? 'bull' : 'bear'}`}>
                        {chg >= 0 ? '+' : ''}₹{chg.toFixed(2)}
                      </td>
                      <td>
                        <Badge variant={chgPct >= 0 ? 'buy' : 'sell'}>
                          {chgPct >= 0 ? '+' : ''}{chgPct.toFixed(2)}%
                        </Badge>
                      </td>
                      <td className="font-mono text-text-muted">{((volume || 0) / 1e6).toFixed(1)}M</td>
                      <td>
                        {alertCount > 0
                          ? <Badge variant="amber">{alertCount} alert{alertCount > 1 ? 's' : ''}</Badge>
                          : <span className="text-text-muted text-xs">—</span>
                        }
                      </td>
                      <td>
                        <button
                          onClick={() => createQuickAlert(s.symbol, price)}
                          className="btn btn-ghost text-[10px] px-2 py-1 flex items-center gap-1">
                          <Plus size={10} /> +2%
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
