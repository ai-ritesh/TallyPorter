import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../../api/client';
import { useWorkspace } from '../../context/WorkspaceContext';
import { formatCurrency } from '../../utils/decimal';

interface Summary {
  revenue: string;
  sales_excluding_tax: string | null;
  sales_tax_known: string;
  sales_with_unknown_tax: number;
  purchases: string;
  expenses: string;
  cost_of_goods_sold: string | null;
  gross_profit: string | null;
  net_profit: string | null;
}

export function FinancialSummary() {
  const { authToken, dataSourceMode, business } = useWorkspace();
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!authToken || dataSourceMode !== 'live') return;
    try {
      const response = await fetch(`${getApiBaseUrl()}/api/v1/reports/financial-summary`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const body = await response.json();
      if (!response.ok || !body.success) throw new Error(body.error?.message || 'Unable to load financial summary');
      setData(body.data);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load financial summary');
    }
  }, [authToken, dataSourceMode]);
  useEffect(() => { void load(); }, [load]);
  const currency = business?.currency ?? 'INR';
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="text-lg font-semibold">Financial summary</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Recorded totals across all dates.</p>
      {dataSourceMode !== 'live' ? <p className="mt-4 text-sm">Connect to your account to view the financial summary.</p> :
        error ? <p role="alert" className="mt-4 text-sm text-red-700">{error}</p> :
        data && <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {[['Sales including tax', data.revenue], ['Purchases', data.purchases], ['Expenses', data.expenses], ['Sales excluding tax', data.sales_excluding_tax], ['Recorded sales tax', data.sales_tax_known]].map(([label, value]) => (
            <div key={label} className="rounded-lg bg-slate-50 p-4 dark:bg-slate-800">
              <p className="text-sm text-slate-600 dark:text-slate-400">{label}</p>
              <p className="mt-1 text-lg font-semibold">{formatCurrency(value, currency)}</p>
            </div>
          ))}
          {data.sales_with_unknown_tax > 0 && <p className="text-sm text-amber-700 sm:col-span-3">Tax-exclusive sales are unavailable: {data.sales_with_unknown_tax} historical sale(s) lack tax details.</p>}
          <p className="text-sm text-slate-600 dark:text-slate-400 sm:col-span-3">Gross and net profit require inventory costing and are not yet available.</p>
        </div>}
    </section>
  );
}
