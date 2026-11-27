import { useState } from 'react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { formatCurrency, getMonthStartDateInputValue, getTodayDateInputValue } from '../../utils/decimal';

type Summary = { included_sales: number; excluded_legacy_sales: number; gst: string; cgst: string; sgst: string; igst: string };
export function GstSalesSummary() {
  const { dataSourceMode, apiBaseUrl, authToken, business } = useWorkspace();
  const [from, setFrom] = useState(getMonthStartDateInputValue);
  const [to, setTo] = useState(getTodayDateInputValue);
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState('');
  const load = async () => {
    setData(null); setError('');
    try {
      const query = new URLSearchParams({ from, to });
      const response = await fetch(`${apiBaseUrl}/api/v1/reports/gst-sales-summary?${query}`, { headers: { Authorization: `Bearer ${authToken}` } });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error?.message ?? 'Could not load GST summary.');
      setData(json.data);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load GST summary.'); }
  };
  return <section className="rounded-xl border border-emerald-200 bg-white p-5 dark:border-emerald-900 dark:bg-slate-900">
    <h2 className="text-lg font-semibold">GST sales summary</h2>
    <p className="mt-1 text-sm text-slate-500">Preliminary output tax from recorded sales. This is not a GST return or filing.</p>
    {dataSourceMode === 'demo' ? <p className="mt-3 text-sm">Switch to Live API to view your business data.</p> : <>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">From<input type="date" value={from} onChange={e => setFrom(e.target.value)} className="mt-1 block rounded border p-2 text-slate-900" /></label>
        <label className="text-sm">To<input type="date" value={to} onChange={e => setTo(e.target.value)} className="mt-1 block rounded border p-2 text-slate-900" /></label>
        <button type="button" onClick={() => void load()} className="rounded bg-emerald-700 px-4 py-2 text-sm text-white">Show summary</button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {data && <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{([['CGST', data.cgst], ['SGST', data.sgst], ['IGST', data.igst], ['Total GST', data.gst]] as const).map(([label, value]) => <div key={label} className="rounded bg-slate-50 p-3 text-slate-900"><p className="text-xs">{label}</p><p className="font-semibold">{formatCurrency(value, business?.currency)}</p></div>)}<p className="col-span-full text-xs text-slate-500">{data.included_sales} sales included. {data.excluded_legacy_sales} older sales excluded because they have no recorded GST breakdown.</p></div>}
    </>}
  </section>;
}
