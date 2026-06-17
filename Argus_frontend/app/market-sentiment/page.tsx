'use client';

import { Activity, Newspaper } from 'lucide-react';
import { Card, ProgressBar, SectionHeader, Badge } from '@/components/ui';
import { useSentiment } from '@/lib/hooks';
import { RadialBarChart, RadialBar, ResponsiveContainer, PolarAngleAxis } from 'recharts';
import { NewsWidget } from '@/components/news/NewsWidget';

const NEWS = [
  { title: 'RBI holds rates steady; maintains accommodative stance',             sentiment: 'positive', source: 'Economic Times',   time: '2h ago' },
  { title: 'FII inflows surge ₹12,400 Cr in March; market bullish',             sentiment: 'positive', source: 'Mint',             time: '3h ago' },
  { title: 'Crude oil hits $80 — inflation concerns resurface',                  sentiment: 'negative', source: 'Business Standard', time: '4h ago' },
  { title: 'IT sector Q4 earnings preview: Cautious optimism ahead',             sentiment: 'neutral',  source: 'Moneycontrol',     time: '5h ago' },
  { title: 'Nifty realty index surges 4% on budget boost',                       sentiment: 'positive', source: 'CNBC-TV18',        time: '6h ago' },
  { title: 'Auto sector faces headwinds from rising raw material costs',          sentiment: 'negative', source: 'BloombergQuint',   time: '7h ago' },
];

export default function MarketSentiment() {
  const { data: sentiment } = useSentiment();
  const score = sentiment?.overall ?? 62;
  const gaugeData = [{ value: score, fill: score > 60 ? '#10b981' : score < 40 ? '#ef4444' : '#f59e0b' }];

  return (
    <div className="space-y-5">
      <div className="fade-in">
        <div className="flex items-center gap-2 mb-1">
          <Activity size={16} className="text-accent-blue" />
          <span className="text-text-muted text-xs uppercase tracking-wider">Sentiment Engine</span>
        </div>
        <h1 className="font-display font-bold text-2xl text-text-primary">Market Sentiment</h1>
        <p className="text-text-secondary text-sm">AI-powered fear & greed index with multi-factor analysis</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 fade-in fade-in-1">
        {/* Gauge */}
        <Card className="flex flex-col items-center">
          <SectionHeader title="Fear & Greed Index" subtitle="Composite score" />
          <ResponsiveContainer width="100%" height={200}>
            <RadialBarChart cx="50%" cy="70%" innerRadius="60%" outerRadius="90%"
              data={gaugeData} startAngle={180} endAngle={0}>
              <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
              <RadialBar background={{ fill: 'rgba(255,255,255,0.05)' }} dataKey="value" cornerRadius={8} />
            </RadialBarChart>
          </ResponsiveContainer>
          <div className="-mt-16 text-center mb-4">
            <p className="font-mono text-5xl font-bold text-text-primary">{score}</p>
            <p className={`text-lg font-semibold mt-1 ${score > 60 ? 'bull' : score < 40 ? 'bear' : 'text-accent-amber'}`}>
              {sentiment?.label}
            </p>
          </div>
          <div className="w-full space-y-1 text-xs">
            {[
              { label: 'Extreme Fear', range: '0–20',   color: '#ef4444' },
              { label: 'Fear',         range: '20–40',  color: '#f97316' },
              { label: 'Neutral',      range: '40–60',  color: '#6b7280' },
              { label: 'Greed',        range: '60–80',  color: '#84cc16' },
              { label: 'Extreme Greed',range: '80–100', color: '#10b981' },
            ].map(z => (
              <div key={z.label} className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full" style={{ background: z.color }} />
                  <span className="text-text-secondary">{z.label}</span>
                </div>
                <span className="font-mono text-text-muted">{z.range}</span>
              </div>
            ))}
          </div>
        </Card>

        {/* Sub-factors */}
        <div className="space-y-3">
          {[
            { label: 'News Sentiment',  value: sentiment?.news     ?? 71, desc: 'Based on 2,400+ articles' },
            { label: 'Social Media',    value: sentiment?.social   ?? 58, desc: 'Twitter/Reddit buzz' },
            { label: 'Options PCR',     value: sentiment?.options  ?? 55, desc: 'Put-call ratio' },
            { label: 'Price Momentum',  value: sentiment?.momentum ?? 64, desc: '30-day momentum' },
          ].map(({ label, value, desc }) => (
            <Card key={label} className="p-4">
              <div className="flex justify-between items-center mb-2">
                <div>
                  <p className="text-sm font-medium text-text-primary">{label}</p>
                  <p className="text-[11px] text-text-muted">{desc}</p>
                </div>
                <span className={`font-mono font-bold text-xl ${value > 60 ? 'bull' : value < 40 ? 'bear' : 'text-accent-amber'}`}>
                  {value}
                </span>
              </div>
              <ProgressBar value={value} color={value > 60 ? 'green' : value < 40 ? 'red' : 'amber'} />
            </Card>
          ))}
        </div>

        {/* History */}
        <Card>
          <SectionHeader title="7-Day History" />
          <div className="space-y-2">
            {[72, 65, 58, 61, 70, 68, score].map((v, i) => {
              const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Today'];
              return (
                <div key={i} className="flex items-center gap-3">
                  <span className="text-[11px] text-text-muted w-8">{labels[i]}</span>
                  <div className="flex-1">
                    <ProgressBar value={v} color={v > 60 ? 'green' : v < 40 ? 'red' : 'amber'} />
                  </div>
                  <span className="font-mono text-xs text-text-secondary w-6">{v}</span>
                </div>
              );
            })}
          </div>
          <div className="mt-4 p-3 rounded-lg bg-bg-secondary border border-border-subtle">
            <p className="text-xs text-text-muted">7-day average</p>
            <p className="font-mono font-bold text-xl text-text-primary">
              65 — <span className="bull text-sm">Greed</span>
            </p>
          </div>
        </Card>
      </div>

      {/* News feed */}
      <Card className="fade-in fade-in-2">
        <SectionHeader title="News Sentiment Feed" subtitle="AI-analysed market news"
          action={<Newspaper size={14} className="text-text-muted" />}
        />
        <NewsWidget limit={12} showHeader={false} />
      </Card>
    </div>
  );
}
