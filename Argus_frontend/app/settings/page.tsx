'use client';

import { useState, useEffect, useCallback } from 'react';
import { Settings, Bell, Shield, Database, Palette, User, Save, RefreshCw, CheckCircle, Moon, Sun, Monitor } from 'lucide-react';
import { Card, SectionHeader, Badge, Tabs } from '@/components/ui';
import { useAppStore } from '@/lib/store';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

export default function SettingsPage() {
  const [tab,        setTab]        = useState('General');
  const [saved,      setSaved]      = useState(false);
  const [apiStatus,  setApiStatus]  = useState<'checking'|'online'|'offline'>('checking');
  const { theme, setTheme, chartType, setChartType, timeframe, setTimeframe } = useAppStore();

  const [settings, setSettings] = useState({
    // General
    currency:       'INR',
    dateFormat:     'DD/MM/YYYY',
    language:       'English',
    // Alerts
    priceAlerts:    true,
    rsiAlerts:      true,
    volumeAlerts:   false,
    emailAlerts:    false,
    email:          '',
    // Data
    cacheQuote:     60,
    cacheOHLCV:     300,
    wsInterval:     2,
    // API
    apiUrl:         API,
    newsApiKey:     '',
  });

  const checkConnection = useCallback(async (url = settings.apiUrl) => {
    setApiStatus('checking');
    try {
      const res = await fetch(`${url.replace(/\/$/, '')}/health`, { cache: 'no-store' });
      setApiStatus(res.ok ? 'online' : 'offline');
    } catch {
      setApiStatus('offline');
    }
  }, [settings.apiUrl]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('argus_settings');
      if (raw) setSettings((current) => ({ ...current, ...JSON.parse(raw) }));
    } catch {}
  }, []);

  // Check backend status
  useEffect(() => {
    const check = async () => {
      await checkConnection(settings.apiUrl);
    };
    check();
    const interval = setInterval(check, 30000);
    return () => clearInterval(interval);
  }, [checkConnection, settings.apiUrl]);

  const saveSettings = () => {
    try {
      localStorage.setItem('argus_settings', JSON.stringify(settings));
      localStorage.setItem('argus_alert_preferences', JSON.stringify({
        priceAlerts: settings.priceAlerts,
        rsiAlerts: settings.rsiAlerts,
        volumeAlerts: settings.volumeAlerts,
        emailAlerts: settings.emailAlerts,
        email: settings.email,
      }));
    } catch {}
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  const clearCache = async () => {
    try {
      await fetch(`${settings.apiUrl.replace(/\/$/, '')}/api/market/cache/clear`, { method: 'POST' });
    } catch {}
    alert('Cache cleared — next data fetch will be fresh from NSE');
  };

  const downloadCsv = (filename: string, rows: Record<string, any>[]) => {
    if (!rows.length) return alert('No rows available to export.');
    const headers = Object.keys(rows[0]);
    const escape = (value: any) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.join(','), ...rows.map((row) => headers.map((h) => escape(row[h])).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportPortfolio = async () => {
    const res = await fetch(`${settings.apiUrl.replace(/\/$/, '')}/api/portfolio/`, { cache: 'no-store' });
    if (!res.ok) return alert('Portfolio export failed.');
    const data = await res.json();
    downloadCsv('argus-portfolio.csv', data.positions || []);
  };

  const exportTrades = async () => {
    const res = await fetch(`${settings.apiUrl.replace(/\/$/, '')}/api/portfolio/trades`, { cache: 'no-store' });
    if (!res.ok) return alert('Trade export failed.');
    downloadCsv('argus-trades.csv', await res.json());
  };

  const resetData = async () => {
    if (!window.confirm('Reset portfolio and local app data? Settings will be preserved.')) return;
    const keepSettings = localStorage.getItem('argus_settings');
    await fetch(`${settings.apiUrl.replace(/\/$/, '')}/api/portfolio/reset`, { method: 'POST' }).catch(() => null);
    localStorage.clear();
    if (keepSettings) localStorage.setItem('argus_settings', keepSettings);
    alert('Portfolio data reset and local app data cleared. Settings were preserved.');
  };

  const set = (key: string, val: any) => setSettings(s => ({ ...s, [key]: val }));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="fade-in flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Settings size={16} className="text-text-muted" />
            <span className="text-text-muted text-xs uppercase tracking-wider">System Settings</span>
          </div>
          <h1 className="font-display font-bold text-2xl text-text-primary">Settings</h1>
          <p className="text-text-secondary text-sm">App preferences · API config · Notification settings · Data management</p>
        </div>
        <button onClick={saveSettings} className="btn btn-primary text-xs flex items-center gap-1.5">
          {saved ? <><CheckCircle size={12} /> Saved!</> : <><Save size={12} /> Save Settings</>}
        </button>
      </div>

      {/* Backend status banner */}
      <div className={`fade-in p-3 rounded-lg border flex items-center gap-3 ${
        apiStatus === 'online'   ? 'bg-bull/8 border-bull/20' :
        apiStatus === 'offline'  ? 'bg-bear/8 border-bear/20' :
        'bg-accent-blue/8 border-accent-blue/20'
      }`}>
        <div className={`pulse-dot ${apiStatus === 'online' ? '' : apiStatus === 'offline' ? 'bg-bear' : 'bg-accent-amber'}`}
          style={{ background: apiStatus === 'online' ? 'var(--bull)' : apiStatus === 'offline' ? 'var(--bear)' : 'var(--accent-amber)' }} />
        <div className="flex-1">
          <p className="text-sm font-semibold text-text-primary">
            Backend: {apiStatus === 'online' ? 'Connected ✅' : apiStatus === 'offline' ? 'Offline ❌' : 'Checking...'}
          </p>
          <p className="text-xs text-text-muted">{API} · Checks every 30s</p>
        </div>
        <Badge variant={apiStatus === 'online' ? 'buy' : apiStatus === 'offline' ? 'sell' : 'neutral'}>
          {apiStatus}
        </Badge>
      </div>

      {/* Settings tabs */}
      <div className="fade-in fade-in-1">
        <Tabs tabs={['General', 'Appearance', 'Alerts', 'Data & API', 'About']} active={tab} onChange={setTab} />
      </div>

      {/* ── General ─────────────────────────────────────────────────────────── */}
      {tab === 'General' && (
        <div className="space-y-4 fade-in">
          <Card>
            <SectionHeader title="Regional Settings" icon={<User size={14} />} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[
                { label: 'Currency', key: 'currency', options: ['INR', 'USD', 'EUR'] },
                { label: 'Date Format', key: 'dateFormat', options: ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'] },
                { label: 'Language', key: 'language', options: ['English', 'Hindi', 'Gujarati', 'Tamil', 'Telugu'] },
              ].map(({ label, key, options }) => (
                <div key={key}>
                  <label className="text-[11px] text-text-muted mb-1 block">{label}</label>
                  <select value={(settings as any)[key]} onChange={e => set(key, e.target.value)}
                    className="input-base w-full px-3 py-2 text-sm">
                    {options.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <SectionHeader title="Account" />
            <div className="flex items-center gap-4 p-4 rounded-xl bg-bg-secondary border border-border-subtle">
              <div className="w-12 h-12 rounded-full bg-accent-blue/20 border-2 border-accent-blue/30 flex items-center justify-center text-lg font-bold text-accent-blue">
                A
              </div>
              <div className="flex-1">
                <p className="font-semibold text-text-primary">ARGUS User</p>
                <p className="text-xs text-text-muted">Local account · No cloud sync</p>
                <p className="text-[11px] text-text-muted mt-0.5">Data stored locally on your machine</p>
              </div>
              <Badge variant="blue">Local</Badge>
            </div>
            <p className="text-[11px] text-text-muted mt-3">
              Cloud sync and multi-device support require a deployed auth service. Local data is stored in SQLite + localStorage.
            </p>
          </Card>
        </div>
      )}

      {/* ── Appearance ──────────────────────────────────────────────────────── */}
      {tab === 'Appearance' && (
        <div className="space-y-4 fade-in">
          <Card>
            <SectionHeader title="Theme" subtitle="Choose your preferred colour scheme" />
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: 'Dark', value: 'dark', icon: <Moon size={20} />, desc: 'Dark navy theme — easy on eyes' },
                { label: 'Light', value: 'light', icon: <Sun size={20} />, desc: 'Clean white theme' },
                { label: 'System', value: 'system', icon: <Monitor size={20} />, desc: 'Follows OS setting' },
              ].map(({ label, value, icon, desc }) => (
                <button key={value} onClick={() => setTheme(value as any)}
                  className={`p-4 rounded-xl border text-left transition-all ${
                    theme === value
                      ? 'bg-accent-blue/15 border-accent-blue/30'
                      : 'bg-bg-secondary border-border-subtle hover:border-border-default'
                  }`}>
                  <div className={`mb-2 ${theme === value ? 'text-accent-blue' : 'text-text-muted'}`}>{icon}</div>
                  <p className={`text-sm font-semibold ${theme === value ? 'text-accent-blue' : 'text-text-primary'}`}>{label}</p>
                  <p className="text-[11px] text-text-muted mt-0.5">{desc}</p>
                  {theme === value && <Badge variant="blue" className="mt-2">Active</Badge>}
                </button>
              ))}
            </div>
          </Card>

          <Card>
            <SectionHeader title="Chart Preferences" />
            <div className="space-y-4">
              {[
                { label: 'Default Chart Type', key: 'chartType', options: ['Candlestick', 'Line', 'Area'] },
                { label: 'Default Timeframe',  key: 'timeframe', options: ['1D','1W','1M','3M','6M','1Y','5Y'] },
              ].map(({ label, key, options }) => (
                <div key={key} className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-text-primary">{label}</p>
                  </div>
                  <select
                    value={key === 'chartType' ? chartType : timeframe}
                    onChange={(event) => {
                      if (key === 'chartType') setChartType(event.target.value as any);
                      else setTimeframe(event.target.value as any);
                    }}
                    className="input-base px-3 py-1.5 text-sm"
                  >
                    {options.map(o => (
                      <option key={o} value={key === 'chartType' ? (o === 'Candlestick' ? 'candlestick' : o.toLowerCase()) : o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* ── Alerts ──────────────────────────────────────────────────────────── */}
      {tab === 'Alerts' && (
        <div className="space-y-4 fade-in">
          <Card>
            <SectionHeader title="Alert Types" subtitle="Choose which alerts to receive" icon={<Bell size={14} />} />
            <div className="space-y-4">
              {[
                { label: 'Price Alerts',  key: 'priceAlerts',  desc: 'Alert when stock crosses your price target' },
                { label: 'RSI Alerts',    key: 'rsiAlerts',    desc: 'Alert when RSI hits overbought/oversold levels' },
                { label: 'Volume Alerts', key: 'volumeAlerts', desc: 'Alert when volume surges above average' },
              ].map(({ label, key, desc }) => (
                <div key={key} className="flex items-center justify-between p-3 rounded-lg bg-bg-secondary border border-border-subtle">
                  <div>
                    <p className="text-sm font-medium text-text-primary">{label}</p>
                    <p className="text-[11px] text-text-muted">{desc}</p>
                  </div>
                  <button onClick={() => set(key, !(settings as any)[key])}
                    className={`w-11 h-6 rounded-full transition-all relative ${(settings as any)[key] ? 'bg-accent-blue' : 'bg-bg-card border border-border-default'}`}>
                    <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${(settings as any)[key] ? 'left-5' : 'left-0.5'}`} />
                  </button>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <SectionHeader title="Email Notifications" subtitle="Get alerts in your inbox (Step 7)" />
            <div className="flex items-center justify-between p-3 rounded-lg bg-bg-secondary border border-border-subtle mb-3">
              <div>
                <p className="text-sm font-medium text-text-primary">Email Alerts</p>
                <p className="text-[11px] text-text-muted">Send triggered alerts to your email</p>
              </div>
              <button onClick={() => set('emailAlerts', !settings.emailAlerts)}
                className={`w-11 h-6 rounded-full transition-all relative ${settings.emailAlerts ? 'bg-accent-blue' : 'bg-bg-card border border-border-default'}`}>
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${settings.emailAlerts ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>
            {settings.emailAlerts && (
              <div>
                <label className="text-[11px] text-text-muted mb-1 block">Email Address</label>
                <input type="email" value={settings.email} onChange={e => set('email', e.target.value)}
                  placeholder="you@example.com" className="input-base w-full px-3 py-2 text-sm" />
                <p className="text-[11px] text-text-muted mt-1">Email delivery requires a configured SendGrid deployment.</p>
              </div>
            )}
          </Card>

          <Card>
            <SectionHeader title="Alert Check Interval" />
            <p className="text-sm text-text-secondary mb-3">
              Backend currently checks all active alerts every <span className="font-semibold text-accent-blue">60 seconds</span>.
            </p>
            <div className="p-3 rounded-lg bg-accent-blue/8 border border-accent-blue/20 text-xs text-text-muted">
              <p className="font-semibold text-accent-blue mb-1">How alerts work:</p>
              <p>1. You create an alert (e.g. RELIANCE above ₹2900)</p>
              <p>2. Backend APScheduler runs every 60s</p>
              <p>3. Fetches live price from yfinance</p>
              <p>4. If condition met → marks alert as triggered</p>
              <p>5. Alert appears in Triggered tab in Alerts Center</p>
            </div>
          </Card>
        </div>
      )}

      {/* ── Data & API ──────────────────────────────────────────────────────── */}
      {tab === 'Data & API' && (
        <div className="space-y-4 fade-in">
          <Card>
            <SectionHeader title="Backend API" subtitle="FastAPI server connection" icon={<Database size={14} />} />
            <div className="space-y-3">
              <div>
                <label className="text-[11px] text-text-muted mb-1 block">API URL</label>
                <input type="text" value={settings.apiUrl} onChange={e => set('apiUrl', e.target.value)}
                  className="input-base w-full px-3 py-2 text-sm font-mono" />
                <p className="text-[11px] text-text-muted mt-1">Change this when deploying to production server</p>
              </div>
              <div className="flex items-center gap-3">
                <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs ${
                  apiStatus === 'online' ? 'bg-bull/8 border-bull/20 text-bull' :
                  apiStatus === 'offline' ? 'bg-bear/8 border-bear/20 text-bear' :
                  'bg-accent-amber/8 border-accent-amber/20 text-accent-amber'
                }`}>
                  <div className="w-2 h-2 rounded-full" style={{
                    background: apiStatus === 'online' ? 'var(--bull)' : apiStatus === 'offline' ? 'var(--bear)' : 'var(--accent-amber)'
                  }} />
                  {apiStatus}
                </div>
                <button onClick={() => checkConnection(settings.apiUrl)} className="btn btn-ghost text-xs flex items-center gap-1">
                  <RefreshCw size={11} /> Test Connection
                </button>
              </div>
            </div>
          </Card>

          <Card>
            <SectionHeader title="Cache Settings" subtitle="How long data is cached before re-fetching" />
            <div className="space-y-4">
              {[
                { label: 'Quote Cache (seconds)',  key: 'cacheQuote', min: 10,  max: 300,  step: 10 },
                { label: 'OHLCV Cache (seconds)',  key: 'cacheOHLCV', min: 60,  max: 1800, step: 60 },
                { label: 'WebSocket Interval (s)', key: 'wsInterval', min: 1,   max: 30,   step: 1  },
              ].map(({ label, key, min, max, step }) => (
                <div key={key}>
                  <div className="flex justify-between text-xs mb-2">
                    <span className="text-text-secondary">{label}</span>
                    <span className="font-mono text-text-primary">{(settings as any)[key]}s</span>
                  </div>
                  <input type="range" min={min} max={max} step={step} value={(settings as any)[key]}
                    onChange={e => set(key, parseInt(e.target.value))}
                    className="w-full accent-blue-500" />
                  <div className="flex justify-between text-[10px] text-text-muted mt-0.5">
                    <span>{min}s</span><span>{max}s</span>
                  </div>
                </div>
              ))}
            </div>
            <button onClick={clearCache} className="btn btn-ghost text-xs mt-4 flex items-center gap-1.5">
              <RefreshCw size={11} /> Clear Server Cache
            </button>
          </Card>

          <Card>
            <SectionHeader title="NewsAPI Key" subtitle="Required for Step 5 — real news sentiment" />
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">API Key</label>
              <input type="password" value={settings.newsApiKey} onChange={e => set('newsApiKey', e.target.value)}
                placeholder="Get free key at newsapi.org" className="input-base w-full px-3 py-2 text-sm font-mono" />
              <div className="mt-2 p-3 rounded-lg bg-accent-amber/8 border border-accent-amber/20 text-xs text-text-muted">
                <p className="font-semibold text-accent-amber mb-1">How to get free NewsAPI key:</p>
                <p>1. Go to <span className="text-accent-blue">newsapi.org</span></p>
                <p>2. Click &quot;Get API Key&quot; — sign up free</p>
                <p>3. Free tier: 100 requests/day</p>
                <p>4. Paste key here and in backend <span className="font-mono">.env</span> file as <span className="font-mono">NEWS_API_KEY=...</span></p>
              </div>
            </div>
          </Card>

          <Card>
            <SectionHeader title="Data Management" />
            <div className="space-y-3">
              {[
                { label: 'Export Portfolio CSV',  action: exportPortfolio, color: 'btn-ghost', desc: 'Download your holdings as CSV' },
                { label: 'Export Trade History',  action: exportTrades, color: 'btn-ghost', desc: 'Download all trades as CSV' },
                { label: 'Reset All App Data',    action: resetData, color: 'btn-sell', desc: 'Clears local app state and resets the paper portfolio' },
              ].map(({ label, action, color, desc }) => (
                <div key={label} className="flex items-center justify-between p-3 rounded-lg bg-bg-secondary border border-border-subtle">
                  <div>
                    <p className="text-sm font-medium text-text-primary">{label}</p>
                    <p className="text-[11px] text-text-muted">{desc}</p>
                  </div>
                  <button onClick={action} className={`btn ${color} text-xs`}>{label.split(' ')[0]}</button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* ── About ───────────────────────────────────────────────────────────── */}
      {tab === 'About' && (
        <div className="space-y-4 fade-in">
          <Card>
            <div className="text-center py-6">
              <div className="w-16 h-16 rounded-2xl bg-accent-blue/20 border-2 border-accent-blue/30 flex items-center justify-center mx-auto mb-4">
                <span className="font-display font-black text-2xl text-accent-blue">A</span>
              </div>
              <h2 className="font-display font-bold text-xl text-text-primary mb-1">ARGUS</h2>
              <p className="text-text-secondary text-sm">AI Financial Intelligence Platform</p>
              <p className="text-text-muted text-xs mt-1">Version 5.0.0 — Local intelligence suite complete</p>
              <div className="flex justify-center gap-2 mt-4">
                <Badge variant="blue">Next.js 14</Badge>
                <Badge variant="buy">FastAPI</Badge>
                <Badge variant="purple">Python</Badge>
                <Badge variant="neutral">SQLite</Badge>
              </div>
            </div>
          </Card>

          <Card>
            <SectionHeader title="Build Progress" />
            <div className="space-y-3">
              {[
                { step: 'Step 1', label: 'FastAPI Backend Scaffold',           done: true  },
                { step: 'Step 2', label: 'Real Market Data + WebSocket',        done: true  },
                { step: 'Step 3', label: 'Frontend Pages & Charts',             done: true  },
                { step: 'Step 4', label: 'Portfolio + Alerts + Paper Trading',  done: true  },
                { step: 'Step 5', label: 'News Sentiment + Fundamental Data',   done: true  },
                { step: 'Step 6', label: 'Lean Ensemble ML Predictions',        done: true  },
                { step: 'Step 7', label: 'Deployment + Auth + Multi-user',      done: false },
              ].map(({ step, label, done }) => (
                <div key={step} className={`flex items-center gap-3 p-3 rounded-lg border ${
                  done ? 'bg-bull/5 border-bull/15' : 'bg-bg-secondary border-border-subtle opacity-60'
                }`}>
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                    done ? 'bg-bull/20 text-bull' : 'bg-bg-card text-text-muted'
                  }`}>
                    {done ? '✓' : step.split(' ')[1]}
                  </div>
                  <div>
                    <p className={`text-sm font-medium ${done ? 'text-text-primary' : 'text-text-secondary'}`}>{label}</p>
                    <p className="text-[11px] text-text-muted">{step}</p>
                  </div>
                  <Badge variant={done ? 'buy' : 'neutral'} className="ml-auto">
                    {done ? 'Complete' : 'Pending'}
                  </Badge>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <SectionHeader title="Tech Stack" />
            <div className="grid grid-cols-2 gap-3">
              {[
                { name: 'Next.js 14', desc: 'React framework + routing', color: '#000' },
                { name: 'FastAPI', desc: 'Python async API server', color: '#009688' },
                { name: 'SQLAlchemy', desc: 'ORM + SQLite database', color: '#3b82f6' },
                { name: 'yfinance', desc: 'NSE/BSE market data', color: '#f59e0b' },
                { name: 'WebSocket', desc: 'Real-time live prices', color: '#10b981' },
                { name: 'Recharts', desc: 'Charts + candlesticks', color: '#8b5cf6' },
                { name: 'Zustand', desc: 'Global state management', color: '#ef4444' },
                { name: 'Tailwind CSS', desc: 'Utility-first styling', color: '#06b6d4' },
                { name: 'pandas', desc: 'TA indicator calculations', color: '#130754' },
                { name: 'APScheduler', desc: 'Background alert checks', color: '#f97316' },
              ].map(({ name, desc, color }) => (
                <div key={name} className="flex items-center gap-3 p-2.5 rounded-lg bg-bg-secondary border border-border-subtle">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center text-[10px] font-bold text-white flex-shrink-0"
                    style={{ background: color }}>
                    {name.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-text-primary">{name}</p>
                    <p className="text-[10px] text-text-muted">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Save button bottom */}
      <div className="fade-in flex justify-end">
        <button onClick={saveSettings} className="btn btn-primary flex items-center gap-2">
          {saved ? <><CheckCircle size={14} /> Settings Saved!</> : <><Save size={14} /> Save All Settings</>}
        </button>
      </div>
    </div>
  );
}
