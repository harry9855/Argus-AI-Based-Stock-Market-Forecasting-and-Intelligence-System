'use client';

import { useEffect, useState } from 'react';
import { Zap, TrendingUp, TrendingDown, BarChart3, RefreshCw } from 'lucide-react';
import { Card, MetricCard, SectionHeader, Badge, ProgressBar, Tabs } from '@/components/ui';
import { useWatchlist, useLivePrices } from '@/lib/hooks';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, LineChart, Line, CartesianGrid } from 'recharts';
import { aiApi } from '@/lib/api';
import { SymbolSearch } from '@/components/market/SymbolSearch';

// Legacy fallback reference values. Live OI context comes from the NSE scraper endpoint.
const FO_DATA: Record<string, any> = {
  RELIANCE: {
    pcr: 0.82, maxPain: 1340, ivPercentile: 42,
    callOI:   [{ strike:1300,oi:450000 },{ strike:1350,oi:820000 },{ strike:1400,oi:1250000 },{ strike:1450,oi:680000 },{ strike:1500,oi:340000 }],
    putOI:    [{ strike:1300,oi:890000 },{ strike:1250,oi:650000 },{ strike:1200,oi:420000 },{ strike:1150,oi:210000 },{ strike:1100,oi:120000 }],
    futuresOI: 18450000, futuresOIChange: 2.4,
    lotSize: 250, expiryDays: 8,
  },
  TCS: {
    pcr: 1.12, maxPain: 3900, ivPercentile: 35,
    callOI:   [{ strike:3800,oi:120000 },{ strike:3900,oi:350000 },{ strike:4000,oi:580000 },{ strike:4100,oi:280000 },{ strike:4200,oi:140000 }],
    putOI:    [{ strike:3800,oi:420000 },{ strike:3700,oi:310000 },{ strike:3600,oi:180000 },{ strike:3500,oi:90000  },{ strike:3400,oi:50000  }],
    futuresOI: 4200000, futuresOIChange: -1.2,
    lotSize: 150, expiryDays: 8,
  },
  INFY: {
    pcr: 0.68, maxPain: 1500, ivPercentile: 58,
    callOI:   [{ strike:1500,oi:380000 },{ strike:1550,oi:620000 },{ strike:1600,oi:840000 },{ strike:1650,oi:420000 },{ strike:1700,oi:180000 }],
    putOI:    [{ strike:1500,oi:260000 },{ strike:1450,oi:190000 },{ strike:1400,oi:130000 },{ strike:1350,oi:80000  },{ strike:1300,oi:40000  }],
    futuresOI: 6800000, futuresOIChange: 3.8,
    lotSize: 300, expiryDays: 8,
  },
};

const DEFAULT_FO = {
  pcr: 0, maxPain: 0, ivPercentile: 0,
  callOI: [], putOI: [], futuresOI: 0, futuresOIChange: 0,
  lotSize: 0, expiryDays: 0,
};

export default function FOIntelligence() {
  const [selected, setSelected] = useState('RELIANCE');
  const [tab,      setTab]      = useState('OI Analysis');
  const [fo,       setFo]       = useState<any>(DEFAULT_FO);
  const [foError,  setFoError]  = useState('');

  const { data: watchlist } = useWatchlist();
  const watchSymbols = watchlist?.map(s => s.symbol) || [];
  const livePrices   = useLivePrices(watchSymbols);
  const lp           = livePrices[selected];

  useEffect(() => {
    setFoError('');
    aiApi.getOptionsContext(selected)
      .then((data) => {
        if (!data.data_available) setFoError(data.error || 'Live NSE options data is unavailable for this symbol.');
        const expiry = data.expiry_date ? new Date(data.expiry_date) : null;
        const expiryDays = expiry ? Math.max(0, Math.ceil((expiry.getTime() - Date.now()) / 86400000)) : 0;
        setFo({
          ...DEFAULT_FO,
          pcr: data.pcr ?? 0,
          maxPain: data.max_pain ?? 0,
          ivPercentile: data.iv_percentile ?? 0,
          callOI: data.top_call_strike ? [{ strike:data.top_call_strike, oi:data.resistance_oi ?? 0 }] : [],
          putOI: data.top_put_strike ? [{ strike:data.top_put_strike, oi:data.support_oi ?? 0 }] : [],
          futuresOI: (data.total_call_oi ?? 0) + (data.total_put_oi ?? 0),
          futuresOIChange: (data.call_oi_change ?? 0) + (data.put_oi_change ?? 0),
          expiryDays,
        });
      })
      .catch(() => {
        setFo(DEFAULT_FO);
        setFoError('Unable to reach the NSE options service.');
      });
  }, [selected]);
  const price = lp?.price || 1364;

  // PCR interpretation
  const pcrLabel  = fo.pcr > 1.2 ? 'Extremely Bullish' : fo.pcr > 0.9 ? 'Bullish' : fo.pcr > 0.6 ? 'Bearish' : 'Extremely Bearish';
  const pcrColor  = fo.pcr > 0.9 ? 'buy' : 'sell';

  // Max pain vs current price
  const priceVsMaxPain = fo.maxPain > 0 ? ((price - fo.maxPain) / fo.maxPain * 100) : 0;

  // Build combined OI chart data
  const oiChartData = [
    ...fo.callOI.map((c: any) => ({ strike: c.strike, callOI: c.oi/1000, putOI: 0 })),
    ...fo.putOI.map((p: any) => ({ strike: p.strike, callOI: 0, putOI: p.oi/1000 })),
  ].reduce((acc: any[], item) => {
    const existing = acc.find(a => a.strike === item.strike);
    if (existing) { existing.callOI += item.callOI; existing.putOI += item.putOI; }
    else acc.push({ ...item });
    return acc;
  }, []).sort((a, b) => a.strike - b.strike);

  const ivHistory = [{ day: 'Current', iv: fo.ivPercentile }];

  return (
    <div className="space-y-5">
      <div className="fade-in">
        <div className="flex items-center gap-2 mb-1">
          <Zap size={16} className="text-accent-purple" />
          <span className="text-text-muted text-xs uppercase tracking-wider">F&O Intelligence Engine</span>
        </div>
        <h1 className="font-display font-bold text-2xl text-text-primary">F&O Intelligence</h1>
        <p className="text-text-secondary text-sm">Open Interest · PCR · Max Pain · IV Percentile · Options Chain</p>
      </div>

      {/* Stock selector */}
      <Card padding="sm" className="fade-in fade-in-1">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-text-muted">Options context is available for NSE F&O symbols when NSE permits access.</p>
          <SymbolSearch onSelect={setSelected} placeholder="Search F&O symbol..." />
        </div>
        <div className="flex flex-wrap gap-2">
          {watchlist?.filter(s => !s.symbol.startsWith('^')).map(s => {
            const lp  = livePrices[s.symbol];
            const pct = lp?.changePercent ?? s.changePercent;
            return (
              <button key={s.symbol} onClick={() => setSelected(s.symbol)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-all border ${
                  selected === s.symbol
                    ? 'bg-accent-purple/15 border-accent-purple/30 text-accent-purple'
                    : 'border-border-subtle text-text-secondary hover:bg-bg-hover'
                }`}>
                <span className="font-semibold">{s.symbol}</span>
                <span className={`font-mono text-[10px] ${pct >= 0 ? 'bull' : 'bear'}`}>
                  {pct >= 0 ? '+' : ''}{pct.toFixed(2)}%
                </span>
              </button>
            );
          })}
        </div>
        {foError && (
          <p className="text-[11px] text-accent-amber mt-2">
            {foError}
          </p>
        )}
      </Card>

      {/* Key F&O metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 fade-in fade-in-2">
        <Card className="p-4">
          <p className="text-[10px] text-text-muted uppercase tracking-wider mb-2">Put-Call Ratio</p>
          <p className="font-mono text-2xl font-bold text-text-primary">{fo.pcr.toFixed(2)}</p>
          <Badge variant={pcrColor} className="mt-1">{pcrLabel}</Badge>
          <p className="text-[10px] text-text-muted mt-2">
            {fo.pcr > 1 ? 'More puts = bearish hedge / bullish signal' : 'More calls = bullish bias / bearish signal'}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] text-text-muted uppercase tracking-wider mb-2">Max Pain</p>
          <p className="font-mono text-2xl font-bold text-text-primary">₹{fo.maxPain.toLocaleString('en-IN')}</p>
          <p className={`text-xs font-medium mt-1 ${priceVsMaxPain >= 0 ? 'bull' : 'bear'}`}>
            {priceVsMaxPain >= 0 ? '+' : ''}{priceVsMaxPain.toFixed(1)}% above max pain
          </p>
          <p className="text-[10px] text-text-muted mt-1">Price tends to move toward max pain at expiry</p>
        </Card>
        <MetricCard title="IV Percentile" value={`${fo.ivPercentile}%`}
          icon={<BarChart3 size={15} />} mono={true} />
        <Card className="p-4">
          <p className="text-[10px] text-text-muted uppercase tracking-wider mb-2">Expiry</p>
          <p className="font-mono text-2xl font-bold text-text-primary">{fo.expiryDays}D</p>
          <p className="text-xs text-text-muted mt-1">Days to monthly expiry</p>
          <p className="text-[10px] text-accent-amber mt-1">
            {fo.expiryDays <= 5 ? '⚠️ Expiry week — high volatility' : 'Normal trading week'}
          </p>
        </Card>
      </div>

      {/* OI Chart + Futures */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 fade-in fade-in-3">
        <div className="xl:col-span-2">
          <Card>
            <SectionHeader title="Open Interest — Options Chain" subtitle="Call OI vs Put OI by strike" />
            {oiChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={oiChartData} margin={{ top: 5, right: 10, bottom: 5, left: 0 }}>
                  <XAxis dataKey="strike" tick={{ fill: '#4a5568', fontSize: 10 }} axisLine={false} tickLine={false}
                    tickFormatter={v => `₹${v}`} />
                  <YAxis tick={{ fill: '#4a5568', fontSize: 10 }} axisLine={false} tickLine={false}
                    tickFormatter={v => `${v}K`} />
                  <Tooltip contentStyle={{ background:'#111826', border:'1px solid rgba(255,255,255,0.06)', borderRadius:10, fontSize:12 }}
                    formatter={(v: number, name: string) => [`${v.toFixed(0)}K contracts`, name === 'callOI' ? 'Call OI' : 'Put OI']} />
                  <Bar dataKey="callOI" fill="rgba(239,68,68,0.7)"  radius={[3,3,0,0]} name="callOI" />
                  <Bar dataKey="putOI"  fill="rgba(16,185,129,0.7)" radius={[3,3,0,0]} name="putOI" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-64 text-text-muted text-sm">
                Select a stock with F&O data
              </div>
            )}
            <div className="flex gap-4 mt-2 text-xs">
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded" style={{ background: 'rgba(239,68,68,0.7)' }} /><span className="text-text-muted">Call OI (Resistance)</span></div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded" style={{ background: 'rgba(16,185,129,0.7)' }} /><span className="text-text-muted">Put OI (Support)</span></div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 bg-accent-amber rounded" /><span className="text-text-muted">Current Price</span></div>
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          {/* Futures OI */}
          <Card>
            <SectionHeader title="Futures OI" subtitle="Open interest trend" />
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-text-muted">Total OI</span>
                  <span className="font-mono text-text-primary">{(fo.futuresOI/1000000).toFixed(1)}M</span>
                </div>
                <ProgressBar value={65} color="blue" />
              </div>
              <div className={`flex items-center justify-between p-3 rounded-lg border ${
                fo.futuresOIChange >= 0 ? 'bg-bull/5 border-bull/15' : 'bg-bear/5 border-bear/15'
              }`}>
                <span className="text-xs text-text-secondary">OI Change</span>
                <div className="flex items-center gap-2">
                  {fo.futuresOIChange >= 0 ? <TrendingUp size={13} className="bull" /> : <TrendingDown size={13} className="bear" />}
                  <span className={`font-mono text-sm font-semibold ${fo.futuresOIChange >= 0 ? 'bull' : 'bear'}`}>
                    {fo.futuresOIChange >= 0 ? '+' : ''}{fo.futuresOIChange.toFixed(1)}%
                  </span>
                </div>
              </div>
              <div className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-xs">
                <p className="text-text-muted mb-1 font-semibold">Interpretation:</p>
                <p className="text-text-secondary">
                  {fo.futuresOIChange > 0 && (lp?.changePercent || 0) > 0
                    ? '📈 Long buildup — Price UP + OI UP = Bullish'
                    : fo.futuresOIChange > 0 && (lp?.changePercent || 0) < 0
                    ? '📉 Short buildup — Price DOWN + OI UP = Bearish'
                    : fo.futuresOIChange < 0 && (lp?.changePercent || 0) > 0
                    ? '💪 Short covering — Price UP + OI DOWN = Squeeze'
                    : '📊 Long unwinding — Price DOWN + OI DOWN = Exit'}
                </p>
              </div>
            </div>
          </Card>

          {/* IV Percentile gauge */}
          <Card>
            <SectionHeader title="IV Percentile" subtitle="Options expensiveness" />
            <div className="text-center py-3">
              <p className="font-mono text-4xl font-bold text-text-primary">{fo.ivPercentile}%</p>
              <Badge variant={fo.ivPercentile > 70 ? 'sell' : fo.ivPercentile < 30 ? 'buy' : 'neutral'} className="mt-2">
                {fo.ivPercentile > 70 ? 'Options Expensive — Sell' : fo.ivPercentile < 30 ? 'Options Cheap — Buy' : 'Neutral IV'}
              </Badge>
            </div>
            <ProgressBar value={fo.ivPercentile} color={fo.ivPercentile > 70 ? 'red' : fo.ivPercentile < 30 ? 'green' : 'amber'} />
            <p className="text-[11px] text-text-muted mt-3">
              {fo.ivPercentile > 70
                ? 'IV high → Options expensive → Consider selling options (covered calls / puts)'
                : fo.ivPercentile < 30
                ? 'IV low → Options cheap → Consider buying options before expected move'
                : 'IV neutral → No strong bias on option strategy'}
            </p>
          </Card>
        </div>
      </div>

      {/* Options strategy suggestions */}
      <Card className="fade-in fade-in-4">
        <SectionHeader title="Suggested Options Strategies" subtitle="Based on PCR, IV, and price action" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              name: 'Bull Call Spread',
              condition: fo.pcr >= 0.8,
              buy: `Buy ${selected} Call @ ₹${Math.round(price/50)*50}`,
              sell: `Sell ${selected} Call @ ₹${Math.round(price/50)*50 + 100}`,
              maxProfit: `₹${(fo.lotSize * 40).toLocaleString()}`,
              maxLoss: `₹${(fo.lotSize * 20).toLocaleString()}`,
              color: 'bull',
              bg: 'bg-bull/5 border-bull/15',
            },
            {
              name: 'Bear Put Spread',
              condition: fo.pcr <= 0.8,
              buy: `Buy ${selected} Put @ ₹${Math.round(price/50)*50}`,
              sell: `Sell ${selected} Put @ ₹${Math.round(price/50)*50 - 100}`,
              maxProfit: `₹${(fo.lotSize * 40).toLocaleString()}`,
              maxLoss: `₹${(fo.lotSize * 20).toLocaleString()}`,
              color: 'bear',
              bg: 'bg-bear/5 border-bear/15',
            },
            {
              name: fo.ivPercentile > 60 ? 'Short Straddle' : 'Long Straddle',
              condition: true,
              buy: fo.ivPercentile > 60 ? `Sell ${selected} ATM Call + Put` : `Buy ${selected} ATM Call + Put`,
              sell: `Expiry: ${fo.expiryDays} days away`,
              maxProfit: fo.ivPercentile > 60 ? 'Time decay' : 'Unlimited',
              maxLoss: fo.ivPercentile > 60 ? 'Unlimited' : 'Premium paid',
              color: 'text-accent-purple',
              bg: 'bg-accent-purple/5 border-accent-purple/15',
            },
          ].map(({ name, buy, sell, maxProfit, maxLoss, color, bg }) => (
            <div key={name} className={`p-4 rounded-xl border ${bg}`}>
              <p className={`font-semibold text-sm mb-3 ${color}`}>{name}</p>
              <div className="space-y-2 text-xs">
                <div><span className="text-text-muted">Leg 1: </span><span className="text-text-primary">{buy}</span></div>
                <div><span className="text-text-muted">Leg 2: </span><span className="text-text-primary">{sell}</span></div>
                <div className="pt-2 border-t border-border-subtle flex justify-between">
                  <span className="bull">Max Profit: {maxProfit}</span>
                  <span className="bear">Max Loss: {maxLoss}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
        <p className="text-[10px] text-text-muted mt-3 text-center">
          Live NSE OI context is shown when available. Always consult a SEBI-registered advisor before trading F&O.
        </p>
      </Card>
    </div>
  );
}
