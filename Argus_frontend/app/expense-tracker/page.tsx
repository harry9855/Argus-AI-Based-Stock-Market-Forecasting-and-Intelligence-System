'use client';

import { useState, useEffect } from 'react';
import { BookOpen, Plus, Trash2, X, TrendingDown, TrendingUp, PieChart } from 'lucide-react';
import { Card, MetricCard, SectionHeader, Badge, Tabs, ProgressBar } from '@/components/ui';
import { PieChart as RePie, Pie, Cell, Tooltip, ResponsiveContainer, BarChart, Bar, XAxis, YAxis } from 'recharts';

const COLORS = ['#3b82f6','#10b981','#f59e0b','#8b5cf6','#ef4444','#06b6d4','#ec4899','#f97316'];

const CATEGORIES = ['Food & Dining','Transport','Shopping','Entertainment','Bills & Utilities','Healthcare','Investment','Others'];

type Expense = { id: string; category: string; amount: number; description: string; date: string; };

const SAMPLE_EXPENSES: Expense[] = [
  { id: '1', category: 'Food & Dining',     amount: 450,   description: 'Swiggy lunch',       date: '2024-05-25' },
  { id: '2', category: 'Investment',        amount: 10000, description: 'SIP — NIFTY 50',     date: '2024-05-24' },
  { id: '3', category: 'Transport',         amount: 280,   description: 'Uber + Metro',        date: '2024-05-24' },
  { id: '4', category: 'Bills & Utilities', amount: 1200,  description: 'Electricity bill',    date: '2024-05-23' },
  { id: '5', category: 'Shopping',          amount: 3400,  description: 'Myntra order',        date: '2024-05-22' },
  { id: '6', category: 'Entertainment',     amount: 649,   description: 'Netflix + Spotify',   date: '2024-05-20' },
  { id: '7', category: 'Healthcare',        amount: 850,   description: 'Pharmacy',            date: '2024-05-18' },
  { id: '8', category: 'Food & Dining',     amount: 1200,  description: 'Weekend dining out',  date: '2024-05-18' },
  { id: '9', category: 'Investment',        amount: 5000,  description: 'Stock purchase — INFY', date: '2024-05-15' },
  { id:'10', category: 'Transport',         amount: 450,   description: 'Petrol',              date: '2024-05-14' },
];

const MONTHLY_BUDGET: Record<string, number> = {
  'Food & Dining':     6000,
  'Transport':         3000,
  'Shopping':          5000,
  'Entertainment':     2000,
  'Bills & Utilities': 5000,
  'Healthcare':        3000,
  'Investment':        20000,
  'Others':            2000,
};

export default function ExpenseTracker() {
  const [expenses, setExpenses]   = useState<Expense[]>([]);
  const [tab,      setTab]        = useState('Overview');
  const [showForm, setShowForm]   = useState(false);
  const [filter,   setFilter]     = useState('All');
  const [form,     setForm]       = useState({ category: CATEGORIES[0], amount: '', description: '', date: new Date().toISOString().split('T')[0] });

  // Load from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('argus_expenses');
      setExpenses(saved ? JSON.parse(saved) : SAMPLE_EXPENSES);
    } catch { setExpenses(SAMPLE_EXPENSES); }
  }, []);

  const saveExpenses = (updated: Expense[]) => {
    setExpenses(updated);
    try { localStorage.setItem('argus_expenses', JSON.stringify(updated)); } catch {}
  };

  const addExpense = () => {
    if (!form.amount || parseFloat(form.amount) <= 0) return;
    const newExp: Expense = {
      id: Date.now().toString(),
      category:    form.category,
      amount:      parseFloat(form.amount),
      description: form.description || form.category,
      date:        form.date,
    };
    saveExpenses([newExp, ...expenses]);
    setForm({ category: CATEGORIES[0], amount: '', description: '', date: new Date().toISOString().split('T')[0] });
    setShowForm(false);
  };

  const deleteExpense = (id: string) => saveExpenses(expenses.filter(e => e.id !== id));

  // Calculations
  const thisMonth   = new Date().toISOString().slice(0, 7);
  const monthlyExp  = expenses.filter(e => e.date.startsWith(thisMonth));
  const totalMonth  = monthlyExp.reduce((s, e) => s + e.amount, 0);
  const totalBudget = Object.values(MONTHLY_BUDGET).reduce((s, v) => s + v, 0);
  const savings     = totalBudget - totalMonth;
  const investmentAmt = monthlyExp.filter(e => e.category === 'Investment').reduce((s, e) => s + e.amount, 0);

  // Category breakdown
  const byCategory = CATEGORIES.map(cat => ({
    name:    cat,
    spent:   monthlyExp.filter(e => e.category === cat).reduce((s, e) => s + e.amount, 0),
    budget:  MONTHLY_BUDGET[cat] || 0,
  })).filter(c => c.spent > 0 || c.budget > 0);

  const pieData = byCategory.filter(c => c.spent > 0).map(c => ({ name: c.name, value: c.spent }));

  const filteredExpenses = filter === 'All' ? expenses : expenses.filter(e => e.category === filter);

  // Monthly trend (last 6 months simulated)
  const trendData = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(); d.setMonth(d.getMonth() - (5 - i));
    const label = d.toLocaleString('en-IN', { month: 'short' });
    return { month: label, spent: 15000 + Math.random() * 10000, budget: totalBudget };
  });

  return (
    <div className="space-y-5">
      <div className="fade-in flex items-start justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <BookOpen size={16} className="text-accent-cyan" />
            <span className="text-text-muted text-xs uppercase tracking-wider">Expense Intelligence</span>
          </div>
          <h1 className="font-display font-bold text-2xl text-text-primary">Expense Tracker</h1>
          <p className="text-text-secondary text-sm">Monthly budget · Category analysis · Spending trends · Savings rate</p>
        </div>
        <button onClick={() => setShowForm(v => !v)} className="btn btn-primary text-xs flex items-center gap-1.5">
          <Plus size={12} /> Add Expense
        </button>
      </div>

      {/* Add form */}
      {showForm && (
        <Card className="fade-in border-accent-cyan/20">
          <div className="flex items-center justify-between mb-4">
            <SectionHeader title="Add New Expense" />
            <button onClick={() => setShowForm(false)} className="text-text-muted hover:text-text-primary"><X size={16} /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Category</label>
              <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                className="input-base w-full px-3 py-2 text-sm">
                {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Amount ₹ *</label>
              <input type="number" value={form.amount} min="1"
                onChange={e => setForm(f => ({ ...f, amount: e.target.value }))}
                placeholder="e.g. 500" className="input-base w-full px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Description</label>
              <input type="text" value={form.description}
                onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                placeholder="e.g. Lunch at office" className="input-base w-full px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-[11px] text-text-muted mb-1 block">Date</label>
              <input type="date" value={form.date}
                onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                className="input-base w-full px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={addExpense} className="btn btn-primary text-xs">Add Expense</button>
            <button onClick={() => setShowForm(false)} className="btn btn-ghost text-xs">Cancel</button>
          </div>
        </Card>
      )}

      {/* Metric cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 fade-in fade-in-1">
        <MetricCard title="Spent This Month"
          value={`₹${(totalMonth/1000).toFixed(1)}K`}
          change={{ value: Math.abs((totalMonth/totalBudget-1)*100), isPositive: totalMonth < totalBudget }}
          icon={<TrendingDown size={15} />} mono={false} />
        <MetricCard title="Monthly Budget"
          value={`₹${(totalBudget/1000).toFixed(0)}K`}
          icon={<BookOpen size={15} />} mono={false} />
        <MetricCard title="Savings"
          value={`${savings >= 0 ? '+' : ''}₹${(savings/1000).toFixed(1)}K`}
          change={{ value: Math.abs(savings/totalBudget*100), isPositive: savings >= 0 }}
          icon={<TrendingUp size={15} />} mono={false} highlight />
        <MetricCard title="Invested"
          value={`₹${(investmentAmt/1000).toFixed(1)}K`}
          icon={<PieChart size={15} />} mono={false} />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 fade-in fade-in-2">
        {/* Spending vs budget by category */}
        <div className="xl:col-span-2">
          <Card>
            <SectionHeader title="Budget vs Spent" subtitle="This month by category" />
            <div className="space-y-3">
              {byCategory.map(({ name, spent, budget }, i) => {
                const pct  = budget > 0 ? Math.min((spent/budget)*100, 120) : 0;
                const over = spent > budget;
                return (
                  <div key={name}>
                    <div className="flex justify-between text-xs mb-1.5">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                        <span className="text-text-secondary">{name}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`font-mono ${over ? 'bear' : 'text-text-primary'}`}>₹{(spent/1000).toFixed(1)}K</span>
                        <span className="text-text-muted">/ ₹{(budget/1000).toFixed(0)}K</span>
                        {over && <Badge variant="sell">Over</Badge>}
                      </div>
                    </div>
                    <ProgressBar value={Math.min(pct, 100)} color={over ? 'red' : pct > 80 ? 'amber' : 'green'} />
                  </div>
                );
              })}
            </div>
          </Card>
        </div>

        {/* Pie + Savings rate */}
        <div className="space-y-4">
          <Card>
            <SectionHeader title="Spending Split" />
            <ResponsiveContainer width="100%" height={150}>
              <RePie>
                <Pie data={pieData} cx="50%" cy="50%" innerRadius={40} outerRadius={65} paddingAngle={3} dataKey="value">
                  {pieData.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip contentStyle={{ background:'#111826', border:'1px solid rgba(255,255,255,0.06)', borderRadius:10, fontSize:12 }}
                  formatter={(v: number) => [`₹${v.toLocaleString()}`, '']} />
              </RePie>
            </ResponsiveContainer>
            <div className="space-y-1 max-h-28 overflow-y-auto">
              {pieData.map(({ name, value }: any, i: number) => (
                <div key={name} className="flex justify-between text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                    <span className="text-text-secondary">{name}</span>
                  </div>
                  <span className="font-mono text-text-primary">{((value/totalMonth)*100).toFixed(0)}%</span>
                </div>
              ))}
            </div>
          </Card>
          <Card className="p-4">
            <p className="text-[10px] text-text-muted uppercase tracking-wider mb-2">Savings Rate</p>
            <p className="font-mono text-3xl font-bold bull">{totalBudget > 0 ? ((savings/totalBudget)*100).toFixed(0) : 0}%</p>
            <p className="text-xs text-text-muted mt-1">
              {savings > 0 ? '✅ On track with savings goal' : '⚠️ Over budget this month'}
            </p>
          </Card>
        </div>
      </div>

      {/* Monthly trend */}
      <Card className="fade-in fade-in-3">
        <SectionHeader title="6-Month Spending Trend" />
        <ResponsiveContainer width="100%" height={180}>
          <BarChart data={trendData} margin={{ top: 5, right: 10, bottom: 5, left: 0 }}>
            <XAxis dataKey="month" tick={{ fill:'#4a5568', fontSize:10 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill:'#4a5568', fontSize:10 }} axisLine={false} tickLine={false}
              tickFormatter={v => `₹${(v/1000).toFixed(0)}K`} />
            <Tooltip contentStyle={{ background:'#111826', border:'1px solid rgba(255,255,255,0.06)', borderRadius:10, fontSize:12 }}
              formatter={(v: number) => [`₹${(v/1000).toFixed(1)}K`, '']} />
            <Bar dataKey="spent"  name="Spent"  fill="#3b82f6" fillOpacity={0.8} radius={[3,3,0,0]} />
            <Bar dataKey="budget" name="Budget" fill="rgba(255,255,255,0.06)" radius={[3,3,0,0]} />
          </BarChart>
        </ResponsiveContainer>
      </Card>

      {/* Expense list */}
      <Card className="fade-in fade-in-4">
        <SectionHeader title="All Transactions"
          action={
            <select value={filter} onChange={e => setFilter(e.target.value)}
              className="input-base px-2 py-1 text-xs">
              <option value="All">All Categories</option>
              {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          }
        />
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th><th></th></tr></thead>
            <tbody>
              {filteredExpenses.slice(0, 20).map(exp => (
                <tr key={exp.id}>
                  <td className="font-mono text-text-muted">{new Date(exp.date).toLocaleDateString('en-IN', { day:'2-digit', month:'short' })}</td>
                  <td><Badge variant="neutral">{exp.category}</Badge></td>
                  <td className="text-text-primary">{exp.description}</td>
                  <td className={`font-mono font-semibold ${exp.category === 'Investment' ? 'bull' : 'bear'}`}>
                    {exp.category === 'Investment' ? '+' : '-'}₹{exp.amount.toLocaleString('en-IN')}
                  </td>
                  <td>
                    <button onClick={() => deleteExpense(exp.id)}
                      className="p-1.5 text-text-muted hover:text-bear hover:bg-bear/10 rounded transition-colors">
                      <Trash2 size={12} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
