'use client';

import Link from 'next/link';
import { ArrowLeft, BarChart3, Bell, Shield, TrendingDown } from 'lucide-react';
import { Badge, Card, SectionHeader } from '@/components/ui';

const PLANNED_FEATURES = [
  {
    title: 'Portfolio VaR',
    body: 'Daily and weekly value-at-risk using real holdings, live prices, and historical volatility.',
    icon: BarChart3,
  },
  {
    title: 'Drawdown Engine',
    body: 'Peak-to-trough risk, recovery time, and downside stress tests across market regimes.',
    icon: TrendingDown,
  },
  {
    title: 'Risk Alerts',
    body: 'Concentration, sector exposure, beta, volatility, and stop-loss monitoring.',
    icon: Bell,
  },
];

export default function RiskAnalysisComingSoon() {
  return (
    <div className="space-y-5">
      <div className="fade-in">
        <div className="mb-1 flex items-center gap-2">
          <Shield size={16} className="text-accent-amber" />
          <span className="text-xs uppercase tracking-wider text-text-muted">Risk Engine</span>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-text-primary">Risk Analysis</h1>
            <p className="text-sm text-text-secondary">
              Portfolio risk analytics are coming soon.
            </p>
          </div>
          <Badge variant="amber">COMING SOON</Badge>
        </div>
      </div>

      <Card className="fade-in fade-in-1">
        <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <SectionHeader
              title="Dedicated Risk Intelligence"
              subtitle="This page is no longer using simulated portfolio risk numbers."
            />
            <p className="max-w-2xl text-sm leading-6 text-text-secondary">
              The previous screen estimated VaR, beta, concentration, and drawdown from portfolio data with placeholder assumptions.
              It has been moved to a coming-soon state until the backend risk engine can calculate these metrics from real market history,
              holdings, and model feedback.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link href="/portfolio" className="btn btn-primary text-xs">
                <ArrowLeft size={13} />
                Back to Portfolio
              </Link>
              <Link href="/model-monitor" className="btn btn-ghost text-xs">
                View Model Monitor
              </Link>
            </div>
          </div>

          <div className="rounded-lg border border-accent-amber/20 bg-accent-amber/5 p-4">
            <p className="text-xs font-bold uppercase tracking-widest text-accent-amber">Planned Release Scope</p>
            <div className="mt-4 space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-text-muted">Real holdings input</span>
                <span className="font-mono text-text-primary">Portfolio</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-text-muted">Market history</span>
                <span className="font-mono text-text-primary">yfinance</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-text-muted">Risk outputs</span>
                <span className="font-mono text-text-primary">VaR / beta / drawdown</span>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {PLANNED_FEATURES.map(({ title, body, icon: Icon }) => (
          <Card key={title} className="fade-in fade-in-2">
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-bg-secondary">
              <Icon size={16} className="text-accent-blue" />
            </div>
            <h2 className="text-sm font-semibold text-text-primary">{title}</h2>
            <p className="mt-2 text-xs leading-5 text-text-muted">{body}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}
