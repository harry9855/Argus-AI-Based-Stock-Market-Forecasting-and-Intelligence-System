'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import {
  LayoutDashboard, TrendingUp, Brain, BarChart3, PieChart,
  Zap, Target, Wallet, DollarSign, TrendingDown, Activity,
  ChevronLeft, ChevronRight, BookOpen, Hexagon, MessageSquare,
  Bell, Settings,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';

type ComingSoonItem = {
  label: string;
  planned: string[];
  release: string;
};

const NAV_GROUPS = [
  {
    label: 'Markets',
    items: [
      { icon: LayoutDashboard, label: 'Market Command Center', href: '/' },
      { icon: Activity, label: 'Market Sentiment', href: '/market-sentiment' },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { icon: Brain, label: 'AI Predictions', href: '/ai-predictions' },
      { icon: BarChart3, label: 'Technical Analysis', href: '/technical-analysis' },
      { icon: PieChart, label: 'Fundamental Analysis', href: '/fundamental-analysis' },
      { icon: Zap, label: 'F&O Intelligence', href: '/fo-intelligence', disabled: true, badge: 'Coming Soon' },
    ],
  },
  {
    label: 'Model',
    items: [
      { icon: Activity, label: 'Model Monitor', href: '/model-monitor' },
      { icon: MessageSquare, label: 'AI Chatbot', href: '/ai-chatbot' },
    ],
  },
  {
    label: 'Portfolio',
    items: [
      { icon: Wallet, label: 'Portfolio', href: '/portfolio' },
      { icon: Target, label: 'Paper Trading', href: '/paper-trading' },
      { icon: DollarSign, label: 'Wealth Management', href: '/wealth-management' },
      { icon: TrendingDown, label: 'Risk Analysis', href: '/risk-analysis', disabled: true, badge: 'Coming Soon' },
    ],
  },
  {
    label: 'Tools',
    items: [
      { icon: Settings, label: 'Settings', href: '/settings' },
      { icon: Bell, label: 'Alerts Center', href: '/alerts-center' },
    ],
  },
];

export function Sidebar({ mobileOpen, onClose }: { mobileOpen?: boolean; onClose?: () => void }) {
  const pathname = usePathname();
  const { sidebarCollapsed, setSidebarCollapsed } = useAppStore();
  const [comingSoon, setComingSoon] = useState<ComingSoonItem | null>(null);

  const openComingSoon = (label: string) => {
    if (label === 'Risk Analysis') {
      setComingSoon({
        label,
        release: 'Version 6.0',
        planned: [
          'Portfolio VaR',
          'Drawdown Tracking',
          'Concentration Risk',
          'Sector Exposure',
          'Beta Monitoring',
          'Risk Alerts',
        ],
      });
      return;
    }
    setComingSoon({
      label,
      release: 'Version 6.0',
      planned: [
        'Options Chain Analytics',
        'PCR Analysis',
        'Max Pain Tracking',
        'OI Build-up Detection',
        'IV Analysis',
        'Option Strategy Builder',
      ],
    });
  };

  return (
    <>
      {/* Mobile overlay */}
      {mobileOpen && (
        <div className="mobile-overlay md:hidden" onClick={onClose} />
      )}

      <aside
        className={`sidebar transition-all duration-250 ${mobileOpen ? 'open' : ''}`}
        style={{ width: sidebarCollapsed ? 64 : 'var(--sidebar-width)' }}
      >
        {/* Logo */}
        <div className="flex items-center justify-between px-4 py-4 border-b border-border-subtle">
          <div className={`flex items-center gap-2 overflow-hidden ${sidebarCollapsed ? 'justify-center w-full' : ''}`}>
            <div className="flex-shrink-0 w-7 h-7 rounded-lg bg-accent-blue/20 border border-accent-blue/30 flex items-center justify-center">
              <Hexagon size={14} className="text-accent-blue" />
            </div>
            {!sidebarCollapsed && (
              <div>
                <span className="font-display font-700 text-sm text-text-primary tracking-wide">ARGUS</span>
                <p className="text-[10px] text-text-muted leading-none mt-0.5">AI Intelligence</p>
              </div>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              onClick={() => setSidebarCollapsed(true)}
              className="text-text-muted hover:text-text-primary transition-colors hidden md:flex"
            >
              <ChevronLeft size={15} />
            </button>
          )}
        </div>

        {/* Collapse expand (when collapsed) */}
        {sidebarCollapsed && (
          <div className="flex justify-center py-2 border-b border-border-subtle">
            <button onClick={() => setSidebarCollapsed(false)} className="text-text-muted hover:text-text-primary transition-colors">
              <ChevronRight size={15} />
            </button>
          </div>
        )}

        {/* Navigation */}
        <nav className="p-3 space-y-5 overflow-y-auto" style={{ height: 'calc(100vh - 80px)' }}>
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!sidebarCollapsed && (
                <p className="text-[10px] font-600 uppercase tracking-widest text-text-muted px-3 mb-2">
                  {group.label}
                </p>
              )}
              <div className="space-y-0.5">
                {group.items.map(({ icon: Icon, label, href, disabled, badge }) => {
                  const isActive = !disabled && pathname === href;
                  if (disabled) {
                    return (
                      <button
                        key={href}
                        type="button"
                        onClick={() => openComingSoon(label)}
                        title={sidebarCollapsed ? `${label}: ${badge}` : undefined}
                        className={`sidebar-link w-full opacity-70 ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
                      >
                        <Icon size={15} className="flex-shrink-0" />
                        {!sidebarCollapsed && (
                          <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                            <span className="truncate">{label}</span>
                            <span className="rounded border border-accent-amber/25 px-1.5 py-0.5 text-[9px] uppercase text-accent-amber">{badge}</span>
                          </span>
                        )}
                      </button>
                    );
                  }
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={onClose}
                      title={sidebarCollapsed ? label : undefined}
                      className={`sidebar-link ${isActive ? 'active' : ''} ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
                    >
                      <Icon size={15} className="flex-shrink-0" />
                      {!sidebarCollapsed && <span>{label}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>
      {comingSoon && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={() => setComingSoon(null)}>
          <div className="w-full max-w-md rounded-lg border border-border-subtle bg-bg-card p-5 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-text-primary">{comingSoon.label}</h2>
                <p className="mt-1 text-sm text-text-secondary">Currently under development.</p>
              </div>
              <button className="text-text-muted hover:text-text-primary" onClick={() => setComingSoon(null)}>x</button>
            </div>
            <p className="mb-2 text-xs font-bold uppercase tracking-widest text-text-muted">Planned Features</p>
            <ul className="space-y-1 text-sm text-text-secondary">
              {comingSoon.planned.map((feature) => (
                <li key={feature}>{feature}</li>
              ))}
            </ul>
            <div className="mt-4 rounded-md border border-accent-amber/25 bg-accent-amber/5 p-3 text-sm">
              <span className="text-text-muted">Expected Release: </span>
              <span className="font-semibold text-accent-amber">{comingSoon.release}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
