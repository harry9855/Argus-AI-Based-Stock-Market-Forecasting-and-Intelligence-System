'use client';

import { CSSProperties, ReactNode } from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';

// ─── Card ─────────────────────────────────────────────────────────────────────

interface CardProps {
  children: ReactNode;
  className?: string;
  interactive?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  onClick?: () => void;
  style?: CSSProperties;
}

export function Card({ children, className = '', interactive = false, padding = 'md', onClick, style }: CardProps) {
  const padMap = { none: '', sm: 'p-3', md: 'p-5', lg: 'p-6' };
  return (
    <div
      onClick={onClick}
      style={style}
      className={`card ${padMap[padding]} ${interactive ? 'card-interactive' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

// ─── Section Header ───────────────────────────────────────────────────────────

export function SectionHeader({ title, subtitle, action, icon }: { title: string; subtitle?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between mb-4">
      <div>
        <h2 className="font-display font-semibold text-text-primary text-base leading-tight flex items-center gap-2">{icon}{title}</h2>
        {subtitle && <p className="text-text-muted text-xs mt-0.5">{subtitle}</p>}
      </div>
      {action && <div className="flex-shrink-0 ml-3">{action}</div>}
    </div>
  );
}

// ─── Metric Card ──────────────────────────────────────────────────────────────

interface MetricCardProps {
  title: string;
  value: string | number;
  unit?: string;
  change?: { value: number; isPositive: boolean };
  icon?: ReactNode;
  className?: string;
  mono?: boolean;
  highlight?: boolean;
  subtitle?: string;
}

export function MetricCard({ title, value, unit, change, icon, className = '', mono = true, highlight = false, subtitle }: MetricCardProps) {
  return (
    <Card className={`fade-in ${className}`}>
      <div className="flex items-start justify-between">
        <div className="min-w-0">
          <p className="text-text-muted text-[11px] font-medium uppercase tracking-wider">{title}</p>
          <div className="flex items-baseline gap-1.5 mt-2">
            <span className={`text-xl font-semibold text-text-primary ${mono ? 'font-mono' : 'font-display'} ${highlight ? 'text-accent-blue' : ''}`}>
              {typeof value === 'number' ? value.toLocaleString('en-IN') : value}
            </span>
            {unit && <span className="text-text-muted text-xs">{unit}</span>}
          </div>
          {change !== undefined && (
            <div className={`flex items-center gap-1 mt-1.5 text-xs font-medium ${change.isPositive ? 'bull' : 'bear'}`}>
              {change.isPositive ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
              <span>{change.isPositive ? '+' : ''}{change.value.toFixed(2)}%</span>
            </div>
          )}
          {subtitle && <p className="text-text-muted text-[11px] mt-1.5">{subtitle}</p>}
        </div>
        {icon && (
          <div className="flex-shrink-0 w-9 h-9 rounded-lg bg-accent-blue/10 border border-accent-blue/15 flex items-center justify-center text-accent-blue">
            {icon}
          </div>
        )}
      </div>
    </Card>
  );
}

// ─── Badge ────────────────────────────────────────────────────────────────────

type BadgeVariant = 'buy' | 'sell' | 'neutral' | 'blue' | 'amber' | 'purple';

export function Badge({ children, variant = 'neutral', className = '' }: { children: ReactNode; variant?: BadgeVariant; className?: string }) {
  const map: Record<BadgeVariant, string> = {
    buy: 'badge-buy',
    sell: 'badge-sell',
    neutral: 'badge-neutral',
    blue: 'bg-accent-blue/10 text-accent-blue border border-accent-blue/20',
    amber: 'bg-accent-amber/10 text-accent-amber border border-accent-amber/20',
    purple: 'bg-accent-purple/10 text-accent-purple border border-accent-purple/20',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${map[variant]} ${className}`}>
      {children}
    </span>
  );
}

// ─── Progress Bar ─────────────────────────────────────────────────────────────

export function ProgressBar({ value, max = 100, color = 'blue', showLabel = false }: {
  value: number; max?: number; color?: 'blue' | 'green' | 'red' | 'amber' | 'purple'; showLabel?: boolean;
}) {
  const pct = Math.min((value / max) * 100, 100);
  const colorMap = { blue: 'bg-accent-blue', green: 'bg-bull', red: 'bg-bear', amber: 'bg-accent-amber', purple: 'bg-accent-purple' };
  return (
    <div className="flex items-center gap-2">
      <div className="progress-bar flex-1">
        <div className={`progress-fill ${colorMap[color]}`} style={{ width: `${pct}%` }} />
      </div>
      {showLabel && <span className="text-[11px] font-mono text-text-secondary w-7 text-right">{Math.round(pct)}%</span>}
    </div>
  );
}

// ─── Signal Dot ───────────────────────────────────────────────────────────────

export function SignalBadge({ signal }: { signal: 'BUY' | 'SELL' | 'NEUTRAL' }) {
  const map = {
    BUY: 'badge-buy',
    SELL: 'badge-sell',
    NEUTRAL: 'badge-neutral',
  };
  return <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold tracking-wide ${map[signal]}`}>{signal}</span>;
}

// ─── Skeleton ─────────────────────────────────────────────────────────────────

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

export function SkeletonCard({ rows = 3 }: { rows?: number }) {
  return (
    <Card>
      <Skeleton className="h-4 w-1/3 mb-4" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className={`h-3 mb-2 ${i === rows - 1 ? 'w-2/3' : 'w-full'}`} />
      ))}
    </Card>
  );
}

// ─── Spinner ──────────────────────────────────────────────────────────────────

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size} height={size}
      viewBox="0 0 24 24" fill="none"
      className="animate-spin text-accent-blue"
    >
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeLinecap="round"
        strokeDasharray="40" strokeDashoffset="20" opacity="0.25" />
      <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

// ─── Divider ──────────────────────────────────────────────────────────────────

export function Divider({ label }: { label?: string }) {
  if (!label) return <div className="border-t border-border-subtle my-4" />;
  return (
    <div className="flex items-center gap-3 my-4">
      <div className="flex-1 border-t border-border-subtle" />
      <span className="text-[10px] uppercase tracking-widest text-text-muted">{label}</span>
      <div className="flex-1 border-t border-border-subtle" />
    </div>
  );
}

// ─── Tabs ─────────────────────────────────────────────────────────────────────

export function Tabs({ tabs, active, onChange }: {
  tabs: string[];
  active: string;
  onChange: (tab: string) => void;
}) {
  return (
    <div className="flex gap-0.5 p-0.5 bg-bg-secondary rounded-lg border border-border-subtle w-fit">
      {tabs.map((tab) => (
        <button
          key={tab}
          onClick={() => onChange(tab)}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
            active === tab
              ? 'bg-accent-blue/15 text-accent-blue border border-accent-blue/25'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          {tab}
        </button>
      ))}
    </div>
  );
}

// ─── Empty State ──────────────────────────────────────────────────────────────

export function EmptyState({ icon, title, subtitle }: { icon?: ReactNode; title: string; subtitle?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      {icon && <div className="mb-3 text-text-muted opacity-50">{icon}</div>}
      <p className="text-text-secondary font-medium text-sm">{title}</p>
      {subtitle && <p className="text-text-muted text-xs mt-1">{subtitle}</p>}
    </div>
  );
}
