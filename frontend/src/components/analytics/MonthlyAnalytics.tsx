import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Crown, IndianRupee, ReceiptText } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { formatCurrency, formatQuantity, parseScaledBigInt } from '../../utils/decimal';

type Data = { month: string; sale_count: number; total: string; days: { date: string; total: string }[]; payments: { method: string; total: string }[]; top_products: { id: string; name: string; unit: string; quantity: string }[] };
const colors = ['#059669', '#0ea5e9', '#8b5cf6', '#f59e0b', '#f43f5e'];
export function MonthlyAnalytics() {
  const { apiBaseUrl, authToken, dataSourceMode, business, refreshVersion, user } = useWorkspace();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (dataSourceMode !== 'live') return;
    try { const response = await fetch(`${apiBaseUrl}/api/v1/reports/sales-overview`, { headers: { Authorization: `Bearer ${authToken}` } }); const json = await response.json(); if (!response.ok) throw new Error(json.error?.message ?? 'Could not load analytics'); setData(json.data); setError(''); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not load analytics'); }
  }, [dataSourceMode, apiBaseUrl, authToken]);
  useEffect(() => { void load(); }, [load, refreshVersion]);
  if (dataSourceMode !== 'live') return <section className="rounded-2xl bg-white p-5 dark:bg-slate-900"><h2 className="font-semibold">Monthly analytics</h2><p className="text-sm text-slate-500">Connect the live API to see your records.</p></section>;
  if (error) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>;
  if (!data) return <p className="text-sm text-slate-500">Loading monthly analytics…</p>;
  const max = data.days.reduce((v, x) => { const n = parseScaledBigInt(x.total, 2); return n > v ? n : v; }, 1n);
  const total = data.payments.reduce((v, x) => v + parseScaledBigInt(x.total, 2), 0n);
  let angle = 0;
  const stops = data.payments.map((entry, i) => { const start = angle; angle += total ? Number(parseScaledBigInt(entry.total, 2) * 10000n / total) / 100 : 0; return `${colors[i % colors.length]} ${start}% ${angle}%`; }).join(', ');
  return <section className="space-y-4" aria-label="Monthly analytics">
    <div className="flex items-end justify-between"><div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">{data.month}</p><h2 className="text-xl font-bold">{user?.role === 'cashier' ? 'Your monthly performance' : 'Sales insights'}</h2></div><BarChart3 className="text-emerald-700" /></div>
    <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-2xl bg-emerald-800 p-5 text-white"><IndianRupee size={20}/><p className="mt-3 text-sm text-emerald-100">Sales this month</p><p className="text-2xl font-bold">{formatCurrency(data.total, business?.currency)}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"><ReceiptText size={20} className="text-emerald-600"/><p className="mt-3 text-sm text-slate-500">Sales recorded</p><p className="text-2xl font-bold">{data.sale_count}</p></div></div>
    <div className="grid gap-4 lg:grid-cols-2"><div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"><h3 className="font-semibold">Daily sales</h3><div className="mt-4 flex h-44 items-end gap-2 overflow-x-auto border-b border-slate-200 pb-2">{data.days.length ? data.days.map(day => <div key={day.date} className="flex h-full min-w-8 flex-col items-center justify-end" title={`${day.date}: ${formatCurrency(day.total, business?.currency)}`}><div className="w-7 rounded-t-lg bg-emerald-600" style={{height: `${Math.max(4, Number(parseScaledBigInt(day.total, 2) * 100n / max))}%`}}/><span className="mt-1 text-xs text-slate-500">{day.date.slice(-2)}</span></div>) : <p className="self-center text-sm text-slate-500">No sales this month yet.</p>}</div></div>
    <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"><h3 className="font-semibold">Payment methods</h3><div className="mt-4 flex flex-wrap items-center gap-6"><div aria-label="Payment method pie chart" className="h-36 w-36 rounded-full" style={{background: total ? `conic-gradient(${stops})` : '#e2e8f0'}}/><div className="space-y-2">{data.payments.length ? data.payments.map((entry,i) => <div key={entry.method} className="flex items-center gap-2 text-sm"><span className="h-3 w-3 rounded-full" style={{background:colors[i % colors.length]}}/><span className="capitalize">{entry.method}</span><strong>{formatCurrency(entry.total, business?.currency)}</strong></div>) : <p className="text-sm text-slate-500">No payments yet.</p>}</div></div></div></div>
    <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"><h3 className="flex items-center gap-2 font-semibold"><Crown size={18} className="text-amber-500"/> Top 5 products</h3><div className="mt-4 grid gap-2 sm:grid-cols-5">{data.top_products.length ? data.top_products.map((p,i) => <div key={p.id} className={`rounded-xl p-3 ${i === 0 ? 'bg-amber-100 text-amber-950' : 'bg-slate-50 text-slate-900'}`}><span className="text-xs font-semibold">#{i+1}</span><p className="mt-2 font-bold">{p.name}</p><p className="text-xs">{formatQuantity(p.quantity)} {p.unit} sold</p></div>) : <p className="text-sm text-slate-500">No products sold yet.</p>}</div></div>
  </section>;
}
