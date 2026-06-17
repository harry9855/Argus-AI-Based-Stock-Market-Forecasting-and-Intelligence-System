'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, Banknote, BarChart3, CalendarClock, CheckCircle2,
  CreditCard, Database, Goal, Landmark, LineChart as LineIcon, PiggyBank,
  Plus, RefreshCw, Save, ShieldCheck, Sparkles, Target, Trash2, TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  Pie, PieChart, PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { Badge, Card, EmptyState, MetricCard, ProgressBar, SectionHeader, Tabs } from '@/components/ui';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

const INCOME_TYPES = ['Salary', 'Business', 'Rental', 'Freelance', 'Dividend', 'Interest', 'Side Income', 'Pension', 'Royalties', 'Agriculture', 'Other'];
const EXPENSE_TYPES = ['Housing', 'Rent', 'Home EMI', 'Vehicle EMI', 'Food', 'Groceries', 'Internet', 'Electricity', 'Mobile', 'Insurance', 'Medical', 'Travel', 'Education', 'Entertainment', 'Subscriptions', 'Children', 'Parents', 'Staff Salary', 'Business Expense', 'Credit Card', 'Other'];
const ASSET_TYPES = ['Stocks', 'Mutual Funds', 'ETF', 'Gold', 'Silver', 'PPF', 'EPF', 'NPS', 'FD', 'Real Estate', 'Cash', 'Savings Account', 'Crypto', 'Business Ownership', 'Other'];
const LIABILITY_TYPES = ['Home Loan', 'Car Loan', 'Personal Loan', 'Education Loan', 'Business Loan', 'Credit Card Debt', 'Other'];
const INSURANCE_TYPES = ['Health Insurance', 'Term Insurance', 'Life Insurance', 'Critical Illness', 'Accident Insurance', 'Vehicle Insurance', 'Property Insurance', 'Other'];
const GOAL_TYPES = ['Buy House', 'Buy Car', 'Buy Bike', 'Start Business', 'Retirement', 'Emergency Fund', 'World Tour', 'Child Education', 'Marriage', 'Custom Goal'];
const SIP_CATEGORIES = ['Large Cap', 'Mid Cap', 'Small Cap', 'Flexi Cap', 'Index Fund', 'International Fund', 'Debt Fund', 'Gold Fund', 'Liquid Fund'];
const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#ef4444', '#14b8a6', '#ec4899'];

type Profile = {
  age: number; gender: string; maritalStatus: string; dependents: number; occupation: string;
  retirementAge: number; riskProfile: 'Conservative' | 'Moderate' | 'Aggressive'; country: string; city: string;
};
type Income = { id: string; sourceType: string; sourceName: string; monthlyAmount: number; annualGrowthRate: number; taxable: boolean };
type Expense = { id: string; category: string; expenseName: string; amount: number; frequency: string };
type Asset = { id: string; assetType: string; assetName: string; currentValue: number; investedValue: number; expectedReturn: number; purchaseDate: string; category: string };
type Liability = { id: string; liabilityType: string; liabilityName: string; principal: number; remainingAmount: number; interestRate: number; emi: number; tenureMonths: number; startDate: string };
type Insurance = { id: string; policyType: string; provider: string; policyNumber: string; premium: number; coverage: number; expiryDate: string; nominee: string };
type FinGoal = { id: string; goalName: string; goalType: string; targetAmount: number; targetDate: string; priority: string; riskLevel: string; currentProgress: number };
type SIP = { id: string; fundName: string; category: string; monthlyAmount: number; currentValue: number; investedValue: number; startDate: string };
type Investment = { id: string; investmentType: string; name: string; investedValue: number; currentValue: number; xirr: number; cagr: number; allocation: number };
type WealthState = { profile: Profile; incomes: Income[]; expenses: Expense[]; assets: Asset[]; liabilities: Liability[]; insurance: Insurance[]; goals: FinGoal[]; sips: SIP[]; investments: Investment[] };

const emptyState: WealthState = {
  profile: { age: 0, gender: '', maritalStatus: 'Single', dependents: 0, occupation: '', retirementAge: 60, riskProfile: 'Moderate', country: 'India', city: '' },
  incomes: [], expenses: [], assets: [], liabilities: [], insurance: [], goals: [], sips: [], investments: [],
};

function id() {
  return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function money(value: number) {
  const n = Number(value || 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 10000000) return `${sign}Rs ${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}Rs ${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}Rs ${(abs / 1000).toFixed(1)}K`;
  return `${sign}Rs ${Math.round(abs).toLocaleString('en-IN')}`;
}

function monthly(amount: number, frequency = 'Monthly') {
  if (frequency === 'Weekly') return amount * 52 / 12;
  if (frequency === 'Quarterly') return amount / 3;
  if (frequency === 'Yearly') return amount / 12;
  return amount;
}

function monthsUntil(date: string) {
  const target = new Date(date).getTime();
  if (!target || Number.isNaN(target)) return 1;
  return Math.max(1, Math.ceil((target - Date.now()) / (30.4375 * 24 * 60 * 60 * 1000)));
}

function fv(amount: number, ratePct: number, months: number) {
  return amount * Math.pow(1 + ratePct / 100 / 12, months);
}

function sipFor(gap: number, ratePct: number, months: number) {
  if (gap <= 0) return 0;
  const r = ratePct / 100 / 12;
  return r <= 0 ? gap / months : gap * r / (Math.pow(1 + r, months) - 1);
}

function tone(score: number) {
  if (score >= 90) return { label: 'Elite', variant: 'buy' as const };
  if (score >= 75) return { label: 'Strong', variant: 'blue' as const };
  if (score >= 60) return { label: 'Average', variant: 'amber' as const };
  if (score >= 40) return { label: 'Weak', variant: 'sell' as const };
  return { label: 'Critical', variant: 'sell' as const };
}

function inputClass() {
  return 'input-base w-full px-3 py-2 text-sm';
}

function NumberInput({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-widest text-text-muted">{label}</span>
      <input type="number" min="0" value={value || ''} onChange={(e) => onChange(Number(e.target.value) || 0)} className={inputClass()} />
    </label>
  );
}

function TextInput({ label, value, onChange, type = 'text' }: { label: string; value: string; type?: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-widest text-text-muted">{label}</span>
      <input type={type} value={value || ''} onChange={(e) => onChange(e.target.value)} className={inputClass()} />
    </label>
  );
}

function SelectInput({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-widest text-text-muted">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass()}>
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
    </label>
  );
}

function calcPlan(state: WealthState, ai: any) {
  const monthlyIncome = state.incomes.reduce((sum, row) => sum + Number(row.monthlyAmount || 0), 0);
  const monthlyExpenses = state.expenses.reduce((sum, row) => sum + monthly(Number(row.amount || 0), row.frequency), 0);
  const savings = monthlyIncome - monthlyExpenses;
  const savingsRate = monthlyIncome > 0 ? savings / monthlyIncome * 100 : 0;
  const totalAssets = state.assets.reduce((sum, row) => sum + Number(row.currentValue || 0), 0) + state.investments.reduce((sum, row) => sum + Number(row.currentValue || 0), 0);
  const invested = state.assets.reduce((sum, row) => sum + Number(row.investedValue || 0), 0) + state.investments.reduce((sum, row) => sum + Number(row.investedValue || 0), 0);
  const liabilities = state.liabilities.reduce((sum, row) => sum + Number(row.remainingAmount || 0), 0);
  const netWorth = totalAssets - liabilities;
  const totalEmi = state.liabilities.reduce((sum, row) => sum + Number(row.emi || 0), 0);
  const liquidAssets = state.assets.filter((a) => ['Cash', 'Savings Account', 'FD'].includes(a.assetType)).reduce((sum, row) => sum + Number(row.currentValue || 0), 0);
  const passiveIncome = state.incomes.filter((row) => ['Rental', 'Dividend', 'Interest', 'Pension', 'Royalties'].includes(row.sourceType)).reduce((sum, row) => sum + Number(row.monthlyAmount || 0), 0);
  const emergencyMonths = state.profile.occupation.toLowerCase().includes('business') ? 12 : state.profile.maritalStatus === 'Married' ? 9 : 6;
  const emergencyTarget = monthlyExpenses * emergencyMonths;
  const emergencyPct = emergencyTarget > 0 ? Math.min(100, liquidAssets / emergencyTarget * 100) : 0;
  const healthCover = state.insurance.filter((i) => i.policyType.includes('Health')).reduce((sum, row) => sum + Number(row.coverage || 0), 0);
  const termCover = state.insurance.filter((i) => i.policyType.includes('Term')).reduce((sum, row) => sum + Number(row.coverage || 0), 0);
  const healthNeeded = ai?.insurance_gap?.health_cover_needed ?? (state.profile.maritalStatus === 'Married' || state.profile.dependents > 0 ? 1500000 : 1000000);
  const termNeeded = ai?.insurance_gap?.term_cover_needed ?? Math.max(0, monthlyIncome * 12 * 15 + liabilities - totalAssets);
  const yearsToRetirement = Math.max(1, (state.profile.retirementAge || 60) - (state.profile.age || 30));
  const retirementRequired = ai?.retirement?.required_corpus ?? monthlyExpenses * 12 * 25 * Math.pow(1.06, yearsToRetirement);
  const retirementProjected = ai?.retirement?.projected_corpus ?? fv(netWorth + Math.max(0, savings) * 12, 10, yearsToRetirement * 12);
  const retirementReadiness = ai?.retirement?.readiness ?? (retirementRequired > 0 ? Math.min(100, retirementProjected / retirementRequired * 100) : 0);
  const healthScore = ai?.financial_health_score ?? (
    emergencyPct * 0.2 +
    Math.min(100, healthCover / Math.max(healthNeeded, 1) * 100) * 0.12 +
    Math.min(100, termCover / Math.max(termNeeded, 1) * 100) * 0.12 +
    Math.max(0, Math.min(100, savingsRate * 3)) * 0.18 +
    Math.max(0, 100 - (monthlyIncome ? totalEmi / monthlyIncome * 200 : 0)) * 0.16 +
    retirementReadiness * 0.22
  );
  const projections = [0, 1, 5, 10, 20].map((year) => ({
    year: year === 0 ? 'Now' : `${year}Y`,
    netWorth: year === 0 ? netWorth : fv(netWorth, 10, year * 12) + Math.max(0, savings) * 12 * year,
    projected: ai?.net_worth_forecast?.find((r: any) => r.year === `${year}Y`)?.value || (year === 0 ? netWorth : fv(netWorth, 10, year * 12) + Math.max(0, savings) * 12 * year),
  }));
  const assetAllocation = Object.values(state.assets.reduce((acc: Record<string, any>, row) => {
    const key = row.assetType || 'Other';
    acc[key] = acc[key] || { name: key, value: 0 };
    acc[key].value += Number(row.currentValue || 0);
    return acc;
  }, {})).filter((row: any) => row.value > 0);
  const cashflow = [
    { name: 'Income', value: monthlyIncome },
    { name: 'Expenses', value: monthlyExpenses },
    { name: 'Savings', value: Math.max(0, savings) },
    { name: 'EMI', value: totalEmi },
  ];
  const goalRows = state.goals.map((goal) => {
    const months = monthsUntil(goal.targetDate);
    const futureTarget = fv(goal.targetAmount, 6, months);
    const gap = Math.max(0, futureTarget - goal.currentProgress);
    const sip = sipFor(gap, 11, months);
    const completion = goal.targetAmount ? Math.min(100, goal.currentProgress / goal.targetAmount * 100) : 0;
    const probability = Math.min(99, Math.max(5, completion + (savings > sip ? 35 : savings > sip * 0.5 ? 18 : 4)));
    return { ...goal, futureTarget, sip, completion, probability };
  });
  const radar = [
    { subject: 'Emergency', score: emergencyPct },
    { subject: 'Insurance', score: Math.min(100, (healthCover / Math.max(healthNeeded, 1) * 50) + (termCover / Math.max(termNeeded, 1) * 50)) },
    { subject: 'Debt', score: Math.max(0, 100 - (monthlyIncome ? totalEmi / monthlyIncome * 200 : 0)) },
    { subject: 'Savings', score: Math.max(0, Math.min(100, savingsRate * 3)) },
    { subject: 'Retirement', score: retirementReadiness },
    { subject: 'Goals', score: goalRows.length ? goalRows.reduce((sum, g) => sum + g.probability, 0) / goalRows.length : 0 },
  ];
  return { monthlyIncome, monthlyExpenses, savings, savingsRate, totalAssets, invested, liabilities, netWorth, totalEmi, liquidAssets, passiveIncome, emergencyTarget, emergencyPct, healthCover, termCover, healthNeeded, termNeeded, retirementRequired, retirementProjected, retirementReadiness, healthScore, projections, assetAllocation, cashflow, goalRows, radar };
}

function RecordShell({ title, count, onAdd, children }: { title: string; count: number; onAdd: () => void; children: React.ReactNode }) {
  return (
    <Card>
      <SectionHeader
        title={title}
        subtitle={`${count} saved record${count === 1 ? '' : 's'}`}
        action={<button className="btn btn-ghost text-xs" onClick={onAdd}><Plus size={12} /> Add</button>}
      />
      <div className="space-y-3">{children}</div>
    </Card>
  );
}

export default function WealthManagement() {
  const [state, setState] = useState<WealthState>(emptyState);
  const [tab, setTab] = useState('Dashboard');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [ai, setAi] = useState<any>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const hasData = state.incomes.length + state.expenses.length + state.assets.length + state.liabilities.length + state.insurance.length + state.goals.length + state.sips.length + state.investments.length > 0;
  const plan = useMemo(() => calcPlan(state, ai), [state, ai]);
  const scoreTone = tone(plan.healthScore);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/wealth/snapshot`, { cache: 'no-store' });
      if (res.ok) setState({ ...emptyState, ...(await res.json()) });
    } finally {
      setLoading(false);
    }
  }, []);

  const saveSnapshot = useCallback(async (silent = false) => {
    setSaving(true);
    try {
      const res = await fetch(`${API}/api/wealth/snapshot`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      });
      if (res.ok) {
        const data = await res.json();
        setLastSaved(data.saved_at);
        if (!silent) {
          setStatus('Data Saved Successfully');
          setTimeout(() => setStatus(''), 3500);
        }
      }
    } finally {
      setSaving(false);
    }
  }, [state]);

  useEffect(() => { loadSnapshot(); }, [loadSnapshot]);

  useEffect(() => {
    if (!hasData) { setAi(null); return; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setAiLoading(true);
      try {
        const res = await fetch(`${API}/api/wealth/allocate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state),
          signal: controller.signal,
        });
        if (res.ok) setAi(await res.json());
      } catch {} finally {
        if (!controller.signal.aborted) setAiLoading(false);
      }
    }, 500);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [state, hasData]);

  useEffect(() => {
    if (!hasData || loading) return;
    const timer = setInterval(() => saveSnapshot(true), 30000);
    return () => clearInterval(timer);
  }, [hasData, loading, saveSnapshot]);

  const patchProfile = <K extends keyof Profile>(key: K, value: Profile[K]) => setState((prev) => ({ ...prev, profile: { ...prev.profile, [key]: value } }));
  const updateRow = <K extends keyof WealthState>(key: K, rowId: string, patch: any) => setState((prev) => ({ ...prev, [key]: (prev[key] as any[]).map((row) => row.id === rowId ? { ...row, ...patch } : row) }));
  const removeRow = <K extends keyof WealthState>(key: K, rowId: string) => setState((prev) => ({ ...prev, [key]: (prev[key] as any[]).filter((row) => row.id !== rowId) }));
  const addRow = <K extends keyof WealthState>(key: K, row: any) => setState((prev) => ({ ...prev, [key]: [...(prev[key] as any[]), { id: id(), ...row }] }));

  if (loading) {
    return <div className="space-y-4"><div className="skeleton h-24 rounded-lg" /><div className="skeleton h-72 rounded-lg" /></div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <Wallet size={16} className="text-accent-blue" />
            <span className="text-xs uppercase tracking-wider text-text-muted">AI Personal Finance Planner</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-text-primary">Wealth Management</h1>
          <p className="max-w-4xl text-sm text-text-secondary">Dashboard-first planning for cashflow, assets, liabilities, insurance, goals, SIPs, investments, and AI allocation.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={hasData ? 'buy' : 'amber'}>{hasData ? 'Database Linked' : 'Onboarding'}</Badge>
          <Badge variant={aiLoading ? 'amber' : 'blue'}>{aiLoading ? 'AI Running' : ai?.model_type ? 'AI Active' : 'Rule Engine Ready'}</Badge>
          {lastSaved && <Badge variant="neutral">Saved {new Date(lastSaved).toLocaleTimeString('en-IN')}</Badge>}
          <button onClick={loadSnapshot} className="btn btn-ghost text-xs"><RefreshCw size={12} /> Refresh</button>
          <button onClick={() => saveSnapshot(false)} disabled={saving} className="btn btn-primary text-xs"><Save size={12} /> {saving ? 'Saving...' : 'Save All'}</button>
        </div>
      </div>

      {status && (
        <div className="rounded-md border border-bull/25 bg-bull/10 px-3 py-2 text-sm text-bull">
          <CheckCircle2 size={14} className="mr-2 inline" /> {status}
        </div>
      )}

      {!hasData && (
        <Card className="border-accent-blue/25">
          <EmptyState
            icon={<Database size={34} />}
            title="Start with your real financial records"
            subtitle="Add one income, expense, asset, liability, insurance policy, goal, SIP, or investment. The dashboard and AI engine will update from database-backed records."
          />
          <div className="flex flex-wrap justify-center gap-2">
            <button className="btn btn-primary text-xs" onClick={() => { addRow('incomes', { sourceType: 'Salary', sourceName: '', monthlyAmount: 0, annualGrowthRate: 0, taxable: true }); setTab('Records'); }}><Plus size={12} /> Add Income</button>
            <button className="btn btn-ghost text-xs" onClick={() => { addRow('assets', { assetType: 'Cash', assetName: '', currentValue: 0, investedValue: 0, expectedReturn: 0, purchaseDate: '', category: 'Liquid' }); setTab('Records'); }}>Add Asset</button>
            <button className="btn btn-ghost text-xs" onClick={() => { addRow('goals', { goalName: '', goalType: 'Emergency Fund', targetAmount: 0, targetDate: '', priority: 'High', riskLevel: 'Low', currentProgress: 0 }); setTab('Goals'); }}>Add Goal</button>
          </div>
        </Card>
      )}

      <Tabs tabs={['Dashboard', 'Records', 'Goals', 'Investments', 'Planning', 'Profile']} active={tab} onChange={setTab} />

      {tab === 'Dashboard' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-6">
            <MetricCard title="Net Worth" value={money(plan.netWorth)} icon={<Landmark size={15} />} mono={false} highlight />
            <MetricCard title="Monthly Income" value={money(plan.monthlyIncome)} icon={<Banknote size={15} />} mono={false} />
            <MetricCard title="Monthly Expenses" value={money(plan.monthlyExpenses)} icon={<CreditCard size={15} />} mono={false} />
            <MetricCard title="Savings Rate" value={`${plan.savingsRate.toFixed(1)}%`} icon={<PiggyBank size={15} />} mono={false} />
            <MetricCard title="Health Score" value={`${plan.healthScore.toFixed(0)}`} subtitle={scoreTone.label} icon={<Activity size={15} />} mono={false} />
            <MetricCard title="Retirement" value={`${plan.retirementReadiness.toFixed(0)}%`} icon={<CalendarClock size={15} />} mono={false} />
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_390px]">
            <Card>
              <SectionHeader title="Net Worth Projection" subtitle="Current wealth, savings engine, and AI forecast path" icon={<LineIcon size={14} className="text-accent-blue" />} />
              <ResponsiveContainer width="100%" height={320}>
                <AreaChart data={plan.projections}>
                  <CartesianGrid stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="year" tick={{ fill: '#8896b0', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#8896b0', fontSize: 10 }} tickFormatter={(v) => `${Math.round(Number(v) / 100000)}L`} />
                  <Tooltip formatter={(v: number) => money(v)} contentStyle={{ background: '#0F172A', border: '1px solid #1E293B', borderRadius: 8 }} />
                  <Area type="monotone" dataKey="projected" name="Projected Wealth" stroke="#3b82f6" fill="rgba(59,130,246,0.16)" strokeWidth={2} />
                  <Line type="monotone" dataKey="netWorth" name="Base Path" stroke="#10b981" strokeWidth={2} dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </Card>

            <Card>
              <SectionHeader title="Asset Allocation" subtitle="From saved assets only" />
              {plan.assetAllocation.length ? (
                <ResponsiveContainer width="100%" height={320}>
                  <PieChart>
                    <Pie data={plan.assetAllocation} dataKey="value" nameKey="name" innerRadius={72} outerRadius={112} paddingAngle={2}>
                      {plan.assetAllocation.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(v: number) => money(v)} contentStyle={{ background: '#0F172A', border: '1px solid #1E293B', borderRadius: 8 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              ) : <EmptyState title="No assets added" subtitle="Add assets to view allocation." />}
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <Card>
              <SectionHeader title="Cashflow" subtitle="Monthly movement" />
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={plan.cashflow}>
                  <CartesianGrid stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="name" tick={{ fill: '#8896b0', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#8896b0', fontSize: 10 }} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}K`} />
                  <Tooltip formatter={(v: number) => money(v)} contentStyle={{ background: '#0F172A', border: '1px solid #1E293B', borderRadius: 8 }} />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                    {plan.cashflow.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </Card>

            <Card>
              <SectionHeader title="Financial Health" subtitle="0-100 score drivers" />
              <ResponsiveContainer width="100%" height={250}>
                <RadarChart data={plan.radar}>
                  <PolarGrid stroke="rgba(255,255,255,0.08)" />
                  <PolarAngleAxis dataKey="subject" tick={{ fill: '#8896b0', fontSize: 10 }} />
                  <Radar dataKey="score" stroke="#10b981" fill="#10b981" fillOpacity={0.18} />
                  <Tooltip contentStyle={{ background: '#0F172A', border: '1px solid #1E293B', borderRadius: 8 }} />
                </RadarChart>
              </ResponsiveContainer>
            </Card>

            <Card>
              <SectionHeader title="AI Recommendation Panel" subtitle="No blank outputs; rule fallback active" icon={<Sparkles size={14} className="text-accent-amber" />} />
              <div className="space-y-3">
                {(ai?.recommendations || ['Add financial records to activate recommendations.']).slice(0, 6).map((rec: string, index: number) => (
                  <div key={`${rec}-${index}`} className="flex gap-3 rounded-md border border-border-subtle bg-bg-secondary p-3">
                    {index < 3 ? <AlertTriangle size={15} className="mt-0.5 text-accent-amber" /> : <CheckCircle2 size={15} className="mt-0.5 text-bull" />}
                    <p className="text-sm leading-5 text-text-secondary">{rec}</p>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'Records' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <RecordShell title="Dynamic Income Sources" count={state.incomes.length} onAdd={() => addRow('incomes', { sourceType: 'Salary', sourceName: '', monthlyAmount: 0, annualGrowthRate: 0, taxable: true })}>
            {state.incomes.map((row) => (
              <div key={row.id} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                <div className="mb-3 flex justify-between gap-3">
                  <SelectInput label="Source Type" value={row.sourceType} options={INCOME_TYPES} onChange={(v) => updateRow('incomes', row.id, { sourceType: v })} />
                  <button className="btn btn-ghost h-9 w-9 p-0" onClick={() => removeRow('incomes', row.id)}><Trash2 size={13} /></button>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <TextInput label={row.sourceType === 'Other' ? 'Income Name' : 'Source Name'} value={row.sourceName} onChange={(v) => updateRow('incomes', row.id, { sourceName: v })} />
                  <NumberInput label="Monthly Amount" value={row.monthlyAmount} onChange={(v) => updateRow('incomes', row.id, { monthlyAmount: v })} />
                  <NumberInput label="Annual Growth %" value={row.annualGrowthRate} onChange={(v) => updateRow('incomes', row.id, { annualGrowthRate: v })} />
                  <label className="mt-5 flex items-center gap-2 rounded-md border border-border-subtle px-3 py-2 text-sm text-text-secondary">
                    <input type="checkbox" checked={row.taxable} onChange={(e) => updateRow('incomes', row.id, { taxable: e.target.checked })} /> Taxable
                  </label>
                </div>
              </div>
            ))}
            {!state.incomes.length && <EmptyState title="No income sources" subtitle="Add salary, business, rental, dividend, pension, or custom income." />}
          </RecordShell>

          <RecordShell title="Dynamic Expenses" count={state.expenses.length} onAdd={() => addRow('expenses', { category: 'Housing', expenseName: '', amount: 0, frequency: 'Monthly' })}>
            {state.expenses.map((row) => (
              <div key={row.id} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                <div className="mb-3 flex justify-between gap-3">
                  <SelectInput label="Category" value={row.category} options={EXPENSE_TYPES} onChange={(v) => updateRow('expenses', row.id, { category: v })} />
                  <button className="btn btn-ghost h-9 w-9 p-0" onClick={() => removeRow('expenses', row.id)}><Trash2 size={13} /></button>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  <TextInput label={row.category === 'Other' ? 'Expense Name' : 'Name'} value={row.expenseName} onChange={(v) => updateRow('expenses', row.id, { expenseName: v })} />
                  <NumberInput label="Amount" value={row.amount} onChange={(v) => updateRow('expenses', row.id, { amount: v })} />
                  <SelectInput label="Frequency" value={row.frequency} options={['Monthly', 'Weekly', 'Quarterly', 'Yearly']} onChange={(v) => updateRow('expenses', row.id, { frequency: v })} />
                </div>
              </div>
            ))}
            {!state.expenses.length && <EmptyState title="No expenses added" subtitle="Add unlimited expenses with frequency." />}
          </RecordShell>

          <RecordShell title="Assets" count={state.assets.length} onAdd={() => addRow('assets', { assetType: 'Stocks', assetName: '', currentValue: 0, investedValue: 0, expectedReturn: 0, purchaseDate: '', category: '' })}>
            {state.assets.map((row) => (
              <div key={row.id} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                <div className="mb-3 flex justify-between gap-3">
                  <SelectInput label="Asset Type" value={row.assetType} options={ASSET_TYPES} onChange={(v) => updateRow('assets', row.id, { assetType: v })} />
                  <button className="btn btn-ghost h-9 w-9 p-0" onClick={() => removeRow('assets', row.id)}><Trash2 size={13} /></button>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  <TextInput label="Asset Name" value={row.assetName} onChange={(v) => updateRow('assets', row.id, { assetName: v })} />
                  <NumberInput label="Current Value" value={row.currentValue} onChange={(v) => updateRow('assets', row.id, { currentValue: v })} />
                  <NumberInput label="Invested Value" value={row.investedValue} onChange={(v) => updateRow('assets', row.id, { investedValue: v })} />
                  <NumberInput label="Expected Return %" value={row.expectedReturn} onChange={(v) => updateRow('assets', row.id, { expectedReturn: v })} />
                  <TextInput label="Purchase Date" type="date" value={row.purchaseDate} onChange={(v) => updateRow('assets', row.id, { purchaseDate: v })} />
                  <TextInput label="Category" value={row.category} onChange={(v) => updateRow('assets', row.id, { category: v })} />
                </div>
              </div>
            ))}
            {!state.assets.length && <EmptyState title="No assets added" subtitle="Add stocks, mutual funds, FD, gold, cash, real estate, crypto, and more." />}
          </RecordShell>

          <RecordShell title="Liabilities" count={state.liabilities.length} onAdd={() => addRow('liabilities', { liabilityType: 'Home Loan', liabilityName: '', principal: 0, remainingAmount: 0, interestRate: 0, emi: 0, tenureMonths: 0, startDate: '' })}>
            {state.liabilities.map((row) => (
              <div key={row.id} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                <div className="mb-3 flex justify-between gap-3">
                  <SelectInput label="Liability Type" value={row.liabilityType} options={LIABILITY_TYPES} onChange={(v) => updateRow('liabilities', row.id, { liabilityType: v })} />
                  <button className="btn btn-ghost h-9 w-9 p-0" onClick={() => removeRow('liabilities', row.id)}><Trash2 size={13} /></button>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  <TextInput label="Name" value={row.liabilityName} onChange={(v) => updateRow('liabilities', row.id, { liabilityName: v })} />
                  <NumberInput label="Principal" value={row.principal} onChange={(v) => updateRow('liabilities', row.id, { principal: v })} />
                  <NumberInput label="Remaining Amount" value={row.remainingAmount} onChange={(v) => updateRow('liabilities', row.id, { remainingAmount: v })} />
                  <NumberInput label="Interest Rate" value={row.interestRate} onChange={(v) => updateRow('liabilities', row.id, { interestRate: v })} />
                  <NumberInput label="EMI" value={row.emi} onChange={(v) => updateRow('liabilities', row.id, { emi: v })} />
                  <NumberInput label="Tenure Months" value={row.tenureMonths} onChange={(v) => updateRow('liabilities', row.id, { tenureMonths: v })} />
                  <TextInput label="Start Date" type="date" value={row.startDate} onChange={(v) => updateRow('liabilities', row.id, { startDate: v })} />
                </div>
              </div>
            ))}
            {!state.liabilities.length && <EmptyState title="No liabilities" subtitle="Add loans or credit card debt to activate loan optimization." />}
          </RecordShell>

          <RecordShell title="Insurance Policies" count={state.insurance.length} onAdd={() => addRow('insurance', { policyType: 'Health Insurance', provider: '', policyNumber: '', premium: 0, coverage: 0, expiryDate: '', nominee: '' })}>
            {state.insurance.map((row) => (
              <div key={row.id} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                <div className="mb-3 flex justify-between gap-3">
                  <SelectInput label="Policy Type" value={row.policyType} options={INSURANCE_TYPES} onChange={(v) => updateRow('insurance', row.id, { policyType: v })} />
                  <button className="btn btn-ghost h-9 w-9 p-0" onClick={() => removeRow('insurance', row.id)}><Trash2 size={13} /></button>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  <TextInput label="Provider" value={row.provider} onChange={(v) => updateRow('insurance', row.id, { provider: v })} />
                  <TextInput label="Policy Number" value={row.policyNumber} onChange={(v) => updateRow('insurance', row.id, { policyNumber: v })} />
                  <NumberInput label="Premium" value={row.premium} onChange={(v) => updateRow('insurance', row.id, { premium: v })} />
                  <NumberInput label="Coverage" value={row.coverage} onChange={(v) => updateRow('insurance', row.id, { coverage: v })} />
                  <TextInput label="Expiry Date" type="date" value={row.expiryDate} onChange={(v) => updateRow('insurance', row.id, { expiryDate: v })} />
                  <TextInput label="Nominee" value={row.nominee} onChange={(v) => updateRow('insurance', row.id, { nominee: v })} />
                </div>
              </div>
            ))}
            {!state.insurance.length && <EmptyState title="No policies added" subtitle="Add health, term, life, critical illness, vehicle, or property insurance." />}
          </RecordShell>
        </div>
      )}

      {tab === 'Goals' && (
        <div className="space-y-5">
          <RecordShell title="Financial Goals" count={state.goals.length} onAdd={() => addRow('goals', { goalName: '', goalType: 'Buy House', targetAmount: 0, targetDate: '', priority: 'Medium', riskLevel: 'Moderate', currentProgress: 0 })}>
            {plan.goalRows.map((row) => (
              <div key={row.id} className="rounded-md border border-border-subtle bg-bg-secondary p-4">
                <div className="mb-3 flex justify-between gap-3">
                  <TextInput label="Goal Name" value={row.goalName} onChange={(v) => updateRow('goals', row.id, { goalName: v })} />
                  <button className="btn btn-ghost h-9 w-9 p-0" onClick={() => removeRow('goals', row.id)}><Trash2 size={13} /></button>
                </div>
                <div className="grid gap-3 md:grid-cols-5">
                  <SelectInput label="Goal Type" value={row.goalType} options={GOAL_TYPES} onChange={(v) => updateRow('goals', row.id, { goalType: v })} />
                  <NumberInput label="Target Amount" value={row.targetAmount} onChange={(v) => updateRow('goals', row.id, { targetAmount: v })} />
                  <NumberInput label="Current Progress" value={row.currentProgress} onChange={(v) => updateRow('goals', row.id, { currentProgress: v })} />
                  <TextInput label="Target Date" type="date" value={row.targetDate} onChange={(v) => updateRow('goals', row.id, { targetDate: v })} />
                  <SelectInput label="Priority" value={row.priority} options={['High', 'Medium', 'Low']} onChange={(v) => updateRow('goals', row.id, { priority: v })} />
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-4">
                  <div className="rounded-md border border-border-subtle p-3"><p className="text-[11px] text-text-muted">Completion</p><p className="font-mono text-text-primary">{row.completion.toFixed(0)}%</p><ProgressBar value={row.completion} color="green" /></div>
                  <div className="rounded-md border border-border-subtle p-3"><p className="text-[11px] text-text-muted">Inflation Target</p><p className="font-mono text-text-primary">{money(row.futureTarget)}</p></div>
                  <div className="rounded-md border border-border-subtle p-3"><p className="text-[11px] text-text-muted">Required SIP</p><p className="font-mono text-accent-blue">{money(row.sip)}</p></div>
                  <div className="rounded-md border border-border-subtle p-3"><p className="text-[11px] text-text-muted">AI Prediction</p><p className="font-mono text-bull">{row.probability.toFixed(0)}%</p></div>
                </div>
              </div>
            ))}
            {!state.goals.length && <EmptyState title="No goals created" subtitle="Create unlimited goals like house, car, retirement, education, travel, or custom goals." />}
          </RecordShell>

          <Card>
            <SectionHeader title="Goal Progress Chart" />
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={plan.goalRows.map((g) => ({ name: g.goalName || g.goalType, completion: g.completion, probability: g.probability }))}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" />
                <XAxis dataKey="name" tick={{ fill: '#8896b0', fontSize: 10 }} />
                <YAxis tick={{ fill: '#8896b0', fontSize: 10 }} />
                <Tooltip contentStyle={{ background: '#0F172A', border: '1px solid #1E293B', borderRadius: 8 }} />
                <Bar dataKey="completion" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="probability" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </Card>
        </div>
      )}

      {tab === 'Investments' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <RecordShell title="SIPs" count={state.sips.length} onAdd={() => addRow('sips', { fundName: '', category: 'Index Fund', monthlyAmount: 0, currentValue: 0, investedValue: 0, startDate: '' })}>
            {state.sips.map((row) => (
              <div key={row.id} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                <div className="mb-3 flex justify-end"><button className="btn btn-ghost h-9 w-9 p-0" onClick={() => removeRow('sips', row.id)}><Trash2 size={13} /></button></div>
                <div className="grid gap-3 md:grid-cols-3">
                  <TextInput label="Fund Name" value={row.fundName} onChange={(v) => updateRow('sips', row.id, { fundName: v })} />
                  <SelectInput label="Category" value={row.category} options={SIP_CATEGORIES} onChange={(v) => updateRow('sips', row.id, { category: v })} />
                  <NumberInput label="Monthly SIP" value={row.monthlyAmount} onChange={(v) => updateRow('sips', row.id, { monthlyAmount: v })} />
                  <NumberInput label="Invested Value" value={row.investedValue} onChange={(v) => updateRow('sips', row.id, { investedValue: v })} />
                  <NumberInput label="Current Value" value={row.currentValue} onChange={(v) => updateRow('sips', row.id, { currentValue: v })} />
                  <TextInput label="Start Date" type="date" value={row.startDate} onChange={(v) => updateRow('sips', row.id, { startDate: v })} />
                </div>
              </div>
            ))}
            {!state.sips.length && <EmptyState title="No SIPs added" subtitle="Add SIPs to calculate monthly investment rate." />}
          </RecordShell>

          <RecordShell title="Investments" count={state.investments.length} onAdd={() => addRow('investments', { investmentType: 'Mutual Funds', name: '', investedValue: 0, currentValue: 0, xirr: 0, cagr: 0, allocation: 0 })}>
            {state.investments.map((row) => (
              <div key={row.id} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                <div className="mb-3 flex justify-end"><button className="btn btn-ghost h-9 w-9 p-0" onClick={() => removeRow('investments', row.id)}><Trash2 size={13} /></button></div>
                <div className="grid gap-3 md:grid-cols-3">
                  <SelectInput label="Type" value={row.investmentType} options={ASSET_TYPES} onChange={(v) => updateRow('investments', row.id, { investmentType: v })} />
                  <TextInput label="Name" value={row.name} onChange={(v) => updateRow('investments', row.id, { name: v })} />
                  <NumberInput label="Invested" value={row.investedValue} onChange={(v) => updateRow('investments', row.id, { investedValue: v })} />
                  <NumberInput label="Current Value" value={row.currentValue} onChange={(v) => updateRow('investments', row.id, { currentValue: v })} />
                  <NumberInput label="XIRR %" value={row.xirr} onChange={(v) => updateRow('investments', row.id, { xirr: v })} />
                  <NumberInput label="CAGR %" value={row.cagr} onChange={(v) => updateRow('investments', row.id, { cagr: v })} />
                </div>
              </div>
            ))}
            {!state.investments.length && <EmptyState title="No investments added" subtitle="Add portfolio investments to track current value, XIRR, CAGR, and allocation." />}
          </RecordShell>

          <Card className="xl:col-span-2">
            <SectionHeader title="Current Portfolio" subtitle="Invested, current value, gain/loss, XIRR and CAGR" />
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Type</th><th>Invested</th><th>Current</th><th>Gain/Loss</th><th>XIRR</th><th>CAGR</th></tr></thead>
                <tbody>
                  {state.investments.map((row) => {
                    const gain = row.currentValue - row.investedValue;
                    return <tr key={row.id}><td>{row.name || '-'}</td><td>{row.investmentType}</td><td>{money(row.investedValue)}</td><td>{money(row.currentValue)}</td><td className={gain >= 0 ? 'bull' : 'bear'}>{money(gain)}</td><td>{row.xirr}%</td><td>{row.cagr}%</td></tr>;
                  })}
                </tbody>
              </table>
              {!state.investments.length && <EmptyState title="No portfolio rows" subtitle="Investment rows will appear here." />}
            </div>
          </Card>
        </div>
      )}

      {tab === 'Planning' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <MetricCard title="Emergency Target" value={money(plan.emergencyTarget)} subtitle={`${plan.emergencyPct.toFixed(0)}% funded`} icon={<ShieldCheck size={15} />} mono={false} />
            <MetricCard title="Required Corpus" value={money(plan.retirementRequired)} icon={<Target size={15} />} mono={false} />
            <MetricCard title="Retirement Gap" value={money(Math.max(0, plan.retirementRequired - plan.retirementProjected))} icon={<CalendarClock size={15} />} mono={false} />
            <MetricCard title="Freedom Age" value={ai?.financial_freedom?.expected_age || 'NA'} subtitle={`${money(plan.passiveIncome)} passive income`} icon={<TrendingUp size={15} />} mono={false} />
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Card>
              <SectionHeader title="Monthly Allocation" subtitle="AI allocation from available surplus" />
              <div className="space-y-3">
                {(ai?.monthly_allocation || []).map((row: any) => (
                  <div key={row.label}>
                    <div className="mb-1 flex justify-between text-xs"><span className="text-text-secondary">{row.label}</span><span className="font-mono text-text-primary">{money(row.amount)} / {row.weight}%</span></div>
                    <ProgressBar value={row.weight} color={row.label.includes('Debt') ? 'red' : row.label.includes('Investment') ? 'green' : 'blue'} />
                  </div>
                ))}
                {!ai?.monthly_allocation?.length && <EmptyState title="No allocation yet" subtitle="Add income and expenses to calculate surplus allocation." />}
              </div>
            </Card>

            <Card>
              <SectionHeader title="Loan Optimizer" subtitle="Closure acceleration and interest saved" />
              <div className="space-y-3">
                {(ai?.loan_optimizer || []).map((loan: any) => (
                  <div key={loan.id} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                    <div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold text-text-primary">{loan.name || 'Loan'}</p><Badge variant="blue">{loan.newClosureMonths || 0} months</Badge></div>
                    <p className="text-sm text-text-secondary">{loan.message}</p>
                    {loan.interestSaved !== undefined && <p className="mt-2 text-xs text-bull">Interest saved: {money(loan.interestSaved)}</p>}
                  </div>
                ))}
                {!state.liabilities.length && <EmptyState title="No loans to optimize" subtitle="Add liabilities to receive EMI optimization." />}
              </div>
            </Card>

            <Card>
              <SectionHeader title="Recommended Asset Mix" subtitle="Risk profile adjusted" />
              <div className="space-y-3">
                {(ai?.recommended_asset_mix || []).map((row: any) => (
                  <div key={row.name}>
                    <div className="mb-1 flex justify-between text-xs"><span className="text-text-secondary">{row.name}</span><span className="font-mono text-text-primary">{row.pct}%</span></div>
                    <ProgressBar value={row.pct} color="purple" />
                  </div>
                ))}
              </div>
            </Card>

            <Card>
              <SectionHeader title="Insurance Gap" subtitle="API-ready recommendation architecture" />
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-md border border-border-subtle bg-bg-secondary p-3"><p className="text-[11px] text-text-muted">Health Needed</p><p className="font-mono text-text-primary">{money(plan.healthNeeded)}</p></div>
                <div className="rounded-md border border-border-subtle bg-bg-secondary p-3"><p className="text-[11px] text-text-muted">Current Health</p><p className="font-mono text-text-primary">{money(plan.healthCover)}</p></div>
                <div className="rounded-md border border-border-subtle bg-bg-secondary p-3"><p className="text-[11px] text-text-muted">Term Needed</p><p className="font-mono text-text-primary">{money(plan.termNeeded)}</p></div>
                <div className="rounded-md border border-border-subtle bg-bg-secondary p-3"><p className="text-[11px] text-text-muted">Current Term</p><p className="font-mono text-text-primary">{money(plan.termCover)}</p></div>
              </div>
              <p className="mt-3 text-xs text-text-muted">Provider plan suggestions are intentionally API-ready. No hardcoded provider list is shown without a real plan source.</p>
            </Card>
          </div>
        </div>
      )}

      {tab === 'Profile' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_360px]">
          <Card>
            <SectionHeader title="User Profile" subtitle="One profile drives all recommendation models" />
            <div className="grid gap-3 md:grid-cols-3">
              <NumberInput label="Age" value={state.profile.age} onChange={(v) => patchProfile('age', v)} />
              <TextInput label="Gender" value={state.profile.gender} onChange={(v) => patchProfile('gender', v)} />
              <SelectInput label="Marital Status" value={state.profile.maritalStatus} options={['Single', 'Married', 'Separated', 'Widowed']} onChange={(v) => patchProfile('maritalStatus', v)} />
              <NumberInput label="Dependents" value={state.profile.dependents} onChange={(v) => patchProfile('dependents', v)} />
              <TextInput label="Occupation" value={state.profile.occupation} onChange={(v) => patchProfile('occupation', v)} />
              <NumberInput label="Retirement Age" value={state.profile.retirementAge} onChange={(v) => patchProfile('retirementAge', v)} />
              <SelectInput label="Risk Profile" value={state.profile.riskProfile} options={['Conservative', 'Moderate', 'Aggressive']} onChange={(v) => patchProfile('riskProfile', v as Profile['riskProfile'])} />
              <TextInput label="Country" value={state.profile.country} onChange={(v) => patchProfile('country', v)} />
              <TextInput label="City" value={state.profile.city} onChange={(v) => patchProfile('city', v)} />
            </div>
          </Card>

          <Card>
            <SectionHeader title="Planner State" />
            <div className="space-y-3">
              <MetricCard title="Saved Records" value={state.incomes.length + state.expenses.length + state.assets.length + state.liabilities.length + state.insurance.length + state.goals.length + state.sips.length + state.investments.length} icon={<Database size={15} />} />
              <MetricCard title="AI Confidence" value={`${Math.round((ai?.confidence || 0) * 100)}%`} icon={<Sparkles size={15} />} />
              <MetricCard title="Health Band" value={scoreTone.label} icon={<BarChart3 size={15} />} mono={false} />
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
