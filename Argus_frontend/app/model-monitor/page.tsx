'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, BarChart2, Brain, CheckCircle, Clock,
  GitBranch, RefreshCw, Shield, Target, XCircle,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { Badge, Card, SectionHeader, Skeleton } from '@/components/ui';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
type Tab = 'overview' | 'predictions' | 'evaluations' | 'retraining' | 'models';

function useFetch<T>(url: string, interval = 0) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error(`${r.status} ${r.statusText || 'Request failed'}`);
      setData(await r.json());
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  }, [url]);
  useEffect(() => {
    load();
    if (!interval) return;
    const t = setInterval(load, interval);
    return () => clearInterval(t);
  }, [interval, load]);
  return { data, loading, error, reload: load };
}

function StatCard({ label, value, sub, tone = 'text-text-primary', icon }: any) {
  return (
    <div className="rounded-lg border border-border-subtle bg-bg-secondary p-4">
      <div className="flex items-center gap-2 mb-2 text-text-muted">
        {icon}<span className="text-[11px] uppercase tracking-wider">{label}</span>
      </div>
      <p className={`text-2xl font-bold font-mono ${tone}`}>{value}</p>
      {sub && <p className="text-xs text-text-muted mt-1">{sub}</p>}
    </div>
  );
}

function ResultBadge({ result }: { result: string }) {
  if (result === 'SUCCESS') return <Badge variant="buy">SUCCESS</Badge>;
  if (result === 'FAIL') return <Badge variant="sell">FAIL</Badge>;
  if (result === 'PARTIAL') return <Badge variant="amber">PARTIAL</Badge>;
  return <Badge>{result || 'PENDING'}</Badge>;
}

function DecisionBadge({ decision }: { decision: any }) {
  if (!decision) return <Badge>UNKNOWN</Badge>;
  if (decision.should_retrain) return <Badge variant="sell">RETRAIN</Badge>;
  if (decision.decision === 'WAIT_FOR_DATA') return <Badge variant="amber">WAIT</Badge>;
  return <Badge variant="buy">HOLD</Badge>;
}

function CompactTable({ headers, children }: { headers: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border-subtle text-text-muted">
            {headers.map((h) => <th key={h} className="text-left pb-2 pr-4 font-medium whitespace-nowrap">{h}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export default function ModelMonitor() {
  const { data: dashboard, loading: dlLoad, error: dashboardError, reload } = useFetch<any>(`${API}/api/monitoring/dashboard`, 60000);
  const { data: feedback, loading: fbLoad, error: feedbackError } = useFetch<any>(`${API}/api/monitoring/feedback`, 60000);
  const { data: trends, loading: trLoad } = useFetch<any[]>(`${API}/api/monitoring/trends?days=90`, 60000);
  const { data: drift } = useFetch<any>(`${API}/api/monitoring/drift`, 60000);
  const { data: preds, loading: predLoad } = useFetch<any[]>(`${API}/api/monitoring/predictions?limit=30`);
  const { data: evals, loading: evalLoad } = useFetch<any[]>(`${API}/api/monitoring/evaluations?limit=30`);
  const { data: retrain, loading: rtLoad } = useFetch<any[]>(`${API}/api/monitoring/retraining-logs?limit=15`);
  const { data: bySymbol } = useFetch<any[]>(`${API}/api/monitoring/accuracy/by-symbol`);
  const { data: models, loading: modLoad } = useFetch<any[]>(`${API}/api/monitoring/model-versions`);
  const [tab, setTab] = useState<Tab>('overview');
  const [trainSymbol, setTrainSymbol] = useState('RELIANCE');
  const [trainHorizon, setTrainHorizon] = useState('1M');
  const [trainStatus, setTrainStatus] = useState('');
  const [trainLoading, setTrainLoading] = useState(false);

  const heatmap = useMemo(() => (bySymbol || []).slice(0, 12), [bySymbol]);
  const reasons = feedback?.top_failure_reasons || [];
  const d = dashboard;

  const runRetrain = async (force = false) => {
    setTrainLoading(true);
    setTrainStatus('');
    try {
      const r = await fetch(`${API}/api/monitoring/retrain?symbol=${encodeURIComponent(trainSymbol)}&horizon_key=${encodeURIComponent(trainHorizon)}&force=${force}`, { method: 'POST' });
      const body = await r.json();
      if (!r.ok) throw new Error(body?.detail || 'Retrain failed');
      setTrainStatus(`${body.accepted ? 'Accepted' : 'Rejected/skipped'}: ${body.reason}`);
    } catch (e) {
      setTrainStatus(e instanceof Error ? e.message : 'Retrain failed');
    } finally {
      setTrainLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="fade-in flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Activity size={16} className="text-accent-purple" />
            <span className="text-text-muted text-xs uppercase tracking-wider">Self-Learning Feedback Engine</span>
          </div>
          <h1 className="font-display font-bold text-2xl text-text-primary">Model Monitor</h1>
          <p className="text-text-secondary text-sm">
            Prediction memory, error analysis, drift detection, and guarded retraining decisions.
          </p>
        </div>
        <button onClick={reload} className="btn btn-ghost text-xs">
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      <div className="flex gap-1 border-b border-border-subtle overflow-x-auto">
        {(['overview', 'predictions', 'evaluations', 'retraining', 'models'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-xs font-medium capitalize border-b-2 whitespace-nowrap ${
              tab === t ? 'border-accent-purple text-accent-purple' : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {(dashboardError || feedbackError) && (
        <div className="rounded-lg border border-accent-amber/25 bg-accent-amber/5 px-4 py-3 text-xs text-accent-amber">
          Model Monitor data is partially unavailable: {dashboardError || feedbackError}
        </div>
      )}

      {tab === 'overview' && (
        <>
          {dlLoad ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24 rounded-lg" />)}
            </div>
          ) : d && (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 fade-in">
              <StatCard label="Predictions" value={d.predictions.total} sub={`${d.predictions.pending} pending`} icon={<Brain size={12} />} />
              <StatCard label="MAPE" value={`${d.accuracy.mape}%`} sub="Mean absolute percentage error" tone={d.accuracy.mape <= 3 ? 'text-green-400' : 'text-yellow-400'} icon={<BarChart2 size={12} />} />
              <StatCard label="RMSE" value={d.accuracy.rmse} sub="Price error magnitude" icon={<Target size={12} />} />
              <StatCard label="Direction" value={`${d.accuracy.direction_accuracy}%`} sub="UP/DOWN hit rate" tone={d.accuracy.direction_accuracy >= 58 ? 'text-green-400' : 'text-red-400'} icon={<CheckCircle size={12} />} />
              <StatCard label="Feedback Errors" value={d.feedback.errors} sub={`${d.feedback.patterns} learned patterns`} tone={d.feedback.errors ? 'text-yellow-400' : 'text-green-400'} icon={<GitBranch size={12} />} />
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <Card className="xl:col-span-2">
              <SectionHeader title="Prediction Accuracy Trend" subtitle="MAPE, RMSE, and directional accuracy from evaluated predictions" />
              {trLoad ? <Skeleton className="h-64" /> : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trends || []}>
                      <CartesianGrid stroke="rgba(255,255,255,0.05)" />
                      <XAxis dataKey="date" tick={{ fill: '#8896b0', fontSize: 10 }} />
                      <YAxis tick={{ fill: '#8896b0', fontSize: 10 }} />
                      <Tooltip contentStyle={{ background: '#0F172A', border: '1px solid #1E293B', borderRadius: 8 }} />
                      <Line type="monotone" dataKey="mape" stroke="#f59e0b" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="rmse" stroke="#06b6d4" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="direction_accuracy" stroke="#10b981" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card>
              <SectionHeader title="Retrain Gate" subtitle="Rolling degradation checks by model type" />
              {fbLoad ? <Skeleton className="h-48" /> : (
                <div className="space-y-3">
                  {Object.entries(feedback?.decisions || {}).map(([mode, decision]: any) => (
                    <div key={mode} className="rounded-lg border border-border-subtle bg-bg-secondary p-3">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-semibold capitalize text-text-primary">{mode}</span>
                        <DecisionBadge decision={decision} />
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px]">
                        <span className="text-text-muted">MAPE <b className="text-text-primary font-mono">{decision.metrics.mape}%</b></span>
                        <span className="text-text-muted">RMSE <b className="text-text-primary font-mono">{decision.metrics.rmse}</b></span>
                        <span className="text-text-muted">Dir <b className="text-text-primary font-mono">{decision.metrics.direction_accuracy}%</b></span>
                      </div>
                      <p className="text-[11px] text-text-muted mt-2">{decision.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <Card>
              <SectionHeader title="Failure Analysis" subtitle="Most common learned root causes" icon={<AlertTriangle size={14} className="text-accent-amber" />} />
              <div className="space-y-3">
                {reasons.map((r: any) => (
                  <div key={r.key}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-text-secondary">{r.label}</span>
                      <span className="font-mono text-text-primary">{r.count}</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-bg-secondary overflow-hidden">
                      <div className="h-full bg-accent-amber" style={{ width: `${Math.min(r.count * 12, 100)}%` }} />
                    </div>
                    <p className="text-[10px] text-text-muted mt-0.5">avg error {r.avg_error_pct}%</p>
                  </div>
                ))}
                {!reasons.length && <p className="text-xs text-text-muted py-6 text-center">No failure memory yet.</p>}
              </div>
            </Card>

            <Card>
              <SectionHeader title="Prediction Success Heatmap" subtitle="By stock, using directional accuracy" />
              <div className="grid grid-cols-2 gap-2">
                {heatmap.map((row: any) => {
                  const acc = row.direction_accuracy || 0;
                  const cls = acc >= 65 ? 'bg-green-500/20 text-green-300 border-green-500/30' : acc >= 55 ? 'bg-amber-500/15 text-amber-300 border-amber-500/25' : 'bg-red-500/15 text-red-300 border-red-500/25';
                  return (
                    <div key={row.symbol} className={`rounded-lg border p-3 ${cls}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs">{row.symbol}</span>
                        <span className="font-mono text-xs">{acc}%</span>
                      </div>
                      <p className="text-[10px] opacity-80 mt-1">{row.total} evals | MAPE {row.mape || row.avg_error_pct}%</p>
                    </div>
                  );
                })}
                {!heatmap.length && <p className="text-xs text-text-muted col-span-2 py-6 text-center">Heatmap appears after evaluations.</p>}
              </div>
            </Card>

            <Card>
              <SectionHeader title="Model Drift Detection" subtitle="Feature, market, and regime drift watch" icon={<Shield size={14} className="text-accent-blue" />} />
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs text-text-muted">Overall drift risk</span>
                <Badge variant={drift?.risk === 'HIGH' ? 'sell' : drift?.risk === 'MEDIUM' ? 'amber' : 'buy'}>{drift?.risk || 'LOW'}</Badge>
              </div>
              <div className="space-y-2">
                {(drift?.signals || []).map((s: any) => (
                  <div key={s.label} className="flex items-center justify-between rounded-lg bg-bg-secondary border border-border-subtle px-3 py-2">
                    <span className="text-xs text-text-secondary">{s.label}</span>
                    <Badge variant={s.status === 'WATCH' ? 'amber' : 'buy'}>{s.status}</Badge>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-text-muted mt-3">
                Sample {drift?.sample || 0}; direction failure {drift?.direction_failure_rate || 0}%; high-vol failures {drift?.high_volatility_failures || 0}.
              </p>
            </Card>
          </div>

          <Card>
            <SectionHeader title="Failure Pattern Memory" subtitle="Repeated weak scenarios stored for future confidence adjustment and training weights" />
            <CompactTable headers={['Pattern', 'Occurrences', 'Avg Error', 'Direction Fail', 'Symbols', 'Action']}>
              {(feedback?.patterns || []).map((p: any) => (
                <tr key={p.id} className="border-b border-border-subtle last:border-0">
                  <td className="py-2 pr-4 font-medium text-text-primary">{p.label}</td>
                  <td className="py-2 pr-4 font-mono">{p.occurrences}</td>
                  <td className="py-2 pr-4 font-mono">{p.avg_error_pct}%</td>
                  <td className="py-2 pr-4 font-mono">{p.direction_fail_rate}%</td>
                  <td className="py-2 pr-4 text-text-muted">{(p.symbols || []).slice(0, 4).join(', ')}</td>
                  <td className="py-2 pr-4 text-text-muted max-w-md">{p.recommended_action}</td>
                </tr>
              ))}
            </CompactTable>
          </Card>
        </>
      )}

      {tab === 'predictions' && (
        <Card>
          <SectionHeader title="Prediction Memory" subtitle="Every prediction saved before evaluation" />
          {predLoad ? <Skeleton className="h-48" /> : (
            <CompactTable headers={['#', 'Symbol', 'Mode', 'Horizon', 'Signal', 'Target', 'Base', 'Confidence', 'Evaluate After', 'Status']}>
              {(preds || []).map((p) => (
                <tr key={p.id} className="border-b border-border-subtle last:border-0">
                  <td className="py-2 pr-4 text-text-muted">{p.id}</td>
                  <td className="py-2 pr-4 font-bold text-text-primary">{p.symbol}</td>
                  <td className="py-2 pr-4 text-text-secondary">{p.mode}</td>
                  <td className="py-2 pr-4">{p.horizon_label}</td>
                  <td className={`py-2 pr-4 font-bold ${p.signal === 'BULLISH' ? 'text-green-400' : 'text-red-400'}`}>{p.signal}</td>
                  <td className="py-2 pr-4 font-mono">Rs {p.predicted_price?.toLocaleString('en-IN')}</td>
                  <td className="py-2 pr-4 font-mono text-text-muted">Rs {p.price_at_prediction?.toLocaleString('en-IN')}</td>
                  <td className="py-2 pr-4 font-mono">{p.confidence?.toFixed(1)}%</td>
                  <td className="py-2 pr-4 text-text-muted">{new Date(p.evaluate_after).toLocaleDateString('en-IN')}</td>
                  <td className="py-2">{p.evaluated ? <Badge variant="buy">EVALUATED</Badge> : <Badge variant="amber">PENDING</Badge>}</td>
                </tr>
              ))}
            </CompactTable>
          )}
        </Card>
      )}

      {tab === 'evaluations' && (
        <Card>
          <SectionHeader title="Evaluations" subtitle="Actual result, MAPE, direction error, and signal error" />
          {evalLoad ? <Skeleton className="h-48" /> : (
            <CompactTable headers={['Symbol', 'Horizon', 'Predicted', 'Actual', 'MAPE', 'Direction', 'Signal', 'Result', 'Reason']}>
              {(evals || []).map((e) => (
                <tr key={e.id} className="border-b border-border-subtle last:border-0">
                  <td className="py-2 pr-4 font-bold text-text-primary">{e.symbol}</td>
                  <td className="py-2 pr-4">{e.horizon_key}</td>
                  <td className="py-2 pr-4 font-mono">Rs {e.predicted_price?.toLocaleString('en-IN')}</td>
                  <td className="py-2 pr-4 font-mono">Rs {e.actual_price?.toLocaleString('en-IN')}</td>
                  <td className={`py-2 pr-4 font-mono font-bold ${(e.mape || 0) <= 3 ? 'text-green-400' : 'text-red-400'}`}>{e.mape?.toFixed(2)}%</td>
                  <td className="py-2 pr-4">{e.direction_correct ? <CheckCircle size={13} className="text-green-400" /> : <XCircle size={13} className="text-red-400" />} {e.predicted_direction}-{e.actual_direction}</td>
                  <td className="py-2 pr-4">{e.signal_correct ? <CheckCircle size={13} className="text-green-400" /> : <XCircle size={13} className="text-red-400" />}</td>
                  <td className="py-2 pr-4"><ResultBadge result={e.result || ''} /></td>
                  <td className="py-2 pr-4 text-text-muted max-w-sm">{e.retrain_reason || 'Within quality band'}</td>
                </tr>
              ))}
            </CompactTable>
          )}
        </Card>
      )}

      {tab === 'retraining' && (
        <div className="space-y-4">
          <Card>
            <SectionHeader title="Offline Artifact Retraining" subtitle="Train a versioned artifact from market history plus failure memory" />
            <div className="grid grid-cols-1 md:grid-cols-[1fr_160px_auto_auto] gap-3">
              <input value={trainSymbol} onChange={(e) => setTrainSymbol(e.target.value.toUpperCase())} className="input-base px-3 py-2 text-sm" placeholder="RELIANCE" />
              <select value={trainHorizon} onChange={(e) => setTrainHorizon(e.target.value)} className="input-base px-3 py-2 text-sm">
                {['TODAY', 'TOMORROW', '1W', '1M', '3M', '6M', '1Y', '2Y', '3Y', '5Y'].map((h) => <option key={h}>{h}</option>)}
              </select>
              <button disabled={trainLoading} onClick={() => runRetrain(false)} className="btn btn-primary text-xs">
                {trainLoading ? <Clock size={12} /> : <RefreshCw size={12} />} Gated Train
              </button>
              <button disabled={trainLoading} onClick={() => runRetrain(true)} className="btn btn-ghost text-xs">
                Force Train
              </button>
            </div>
            {trainStatus && <p className="text-xs text-text-muted mt-3">{trainStatus}</p>}
          </Card>

          <Card>
            <SectionHeader title="Retraining History" subtitle="Guarded decisions: accepted, rejected, skipped, or waiting for data" />
            {rtLoad ? <Skeleton className="h-48" /> : (
              <div className="space-y-3">
              {(retrain || []).map((r) => (
                <div key={r.id} className="rounded-lg border border-border-subtle bg-bg-secondary p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-text-primary">{r.trigger_reason}</p>
                      <p className="text-xs text-text-muted">{new Date(r.triggered_at).toLocaleString('en-IN')} {r.horizon_key ? `| ${r.horizon_key}` : ''}</p>
                    </div>
                    <Badge variant={r.status === 'SUCCESS' ? 'buy' : r.status === 'REJECTED' ? 'sell' : 'amber'}>{r.status || 'SKIPPED'}</Badge>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3 text-xs">
                    <span className="text-text-muted">Old acc <b className="text-text-primary font-mono">{r.old_accuracy ? `${(r.old_accuracy * 100).toFixed(1)}%` : '-'}</b></span>
                    <span className="text-text-muted">New acc <b className="text-text-primary font-mono">{r.new_accuracy ? `${(r.new_accuracy * 100).toFixed(1)}%` : '-'}</b></span>
                    <span className="text-text-muted">Evaluations <b className="text-text-primary font-mono">{r.total_predictions || 0}</b></span>
                    <span className="text-text-muted">Duration <b className="text-text-primary font-mono">{r.duration_seconds || 0}s</b></span>
                  </div>
                  {r.error_message && <p className="text-xs text-text-muted mt-3">{r.error_message}</p>}
                </div>
              ))}
              {(!retrain || !retrain.length) && <p className="text-xs text-text-muted py-8 text-center">No retraining audits recorded yet.</p>}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'models' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Card>
            <SectionHeader title="Model Registry" subtitle="Stored model versions and validation metrics" />
            {modLoad ? <Skeleton className="h-48" /> : (
              <div className="space-y-3">
                {(models || []).map((m) => (
                  <div key={m.id} className="rounded-lg border border-border-subtle bg-bg-secondary p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-text-primary">{m.version}</span>
                      {m.is_active ? <Badge variant="purple">ACTIVE</Badge> : <Badge>ARCHIVE</Badge>}
                    </div>
                    <div className="grid grid-cols-4 gap-3 text-xs">
                      <span className="text-text-muted">Acc <b className="text-text-primary font-mono">{m.accuracy ? `${(m.accuracy * 100).toFixed(1)}%` : '-'}</b></span>
                      <span className="text-text-muted">AUC <b className="text-text-primary font-mono">{m.auc?.toFixed(3) || '-'}</b></span>
                      <span className="text-text-muted">Rows <b className="text-text-primary font-mono">{m.training_rows || '-'}</b></span>
                      <span className="text-text-muted">Feat <b className="text-text-primary font-mono">{m.feature_count || '-'}</b></span>
                    </div>
                  </div>
                ))}
                {(!models || !models.length) && <p className="text-xs text-text-muted py-8 text-center">No offline model artifacts registered yet.</p>}
              </div>
            )}
          </Card>

          <Card>
            <SectionHeader title="Model Comparison" subtitle="Current, previous, and best historical candidates" />
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={(models || []).slice(0, 6).map((m) => ({ version: m.version, accuracy: Math.round((m.accuracy || 0) * 100), auc: Math.round((m.auc || 0) * 100) }))}>
                  <CartesianGrid stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="version" tick={{ fill: '#8896b0', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#8896b0', fontSize: 10 }} />
                  <Tooltip contentStyle={{ background: '#0F172A', border: '1px solid #1E293B', borderRadius: 8 }} />
                  <Bar dataKey="accuracy" radius={[4, 4, 0, 0]}>
                    {(models || []).slice(0, 6).map((_: any, i: number) => <Cell key={i} fill={i === 0 ? '#8b5cf6' : '#3b82f6'} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-text-muted mt-3">
              Replacement is allowed only after walk-forward validation improves MAPE, RMSE, and directional accuracy.
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}
