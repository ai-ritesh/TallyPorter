import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, ArrowDownToLine, ArrowRight, Boxes, CircleDollarSign,
  FilePlus2, PackagePlus, ReceiptIndianRupee, RefreshCw, TrendingUp, Trophy,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { DashboardSummary, InventoryItem, Purchase, Sale } from '../types/api';
import { formatCurrency, formatDateTimeIST, formatQuantity } from '../utils/decimal';
import { DataTableSkeleton } from '../components/ui/DataTableSkeleton';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { StockStatusText } from '../components/ui/StatusText';

interface Activity {
  id: string;
  kind: 'sale' | 'purchase';
  timestamp: string;
  total: string;
  detail: string;
}

export function DashboardPage() {
  const { client, business, navigate, refreshVersion, contextError, user, dataSourceMode } = useWorkspace();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [lowStock, setLowStock] = useState<InventoryItem[]>([]);
  const [stockUnavailable, setStockUnavailable] = useState(false);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [activityUnavailable, setActivityUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryResult, inventoryResult, salesResult, purchasesResult] = await Promise.allSettled([
        client.getDashboardSummary(),
        client.getInventory({ low_stock: true, page: 1, page_size: 2 }),
        client.listSales({ page: 1, page_size: 5 }),
        client.listPurchases({ page: 1, page_size: 5 }),
      ]);
      if (summaryResult.status === 'fulfilled') setSummary(summaryResult.value);
      else { setSummary(null); setError(summaryResult.reason); }
      if (inventoryResult.status === 'fulfilled') {
        setLowStock(inventoryResult.value.items.slice(0, 2));
        setStockUnavailable(false);
      } else { setLowStock([]); setStockUnavailable(true); }

      const combined: Activity[] = [];
      if (salesResult.status === 'fulfilled') {
        for (const sale of salesResult.value.items as Sale[]) {
          combined.push({
            id: sale.id, kind: 'sale', timestamp: sale.sold_at, total: sale.total,
            detail: `${sale.items.length} item${sale.items.length === 1 ? '' : 's'} · ${(sale.payment_method ?? 'other').toUpperCase()}`,
          });
        }
      }
      if (purchasesResult.status === 'fulfilled') {
        for (const purchase of purchasesResult.value.items as Purchase[]) {
          combined.push({
            id: purchase.id, kind: 'purchase', timestamp: purchase.purchased_at, total: purchase.total,
            detail: `${purchase.items.length} item${purchase.items.length === 1 ? '' : 's'}`,
          });
        }
      }
      combined.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      setActivity(combined.slice(0, 5));
      setActivityUnavailable(salesResult.status === 'rejected' || purchasesResult.status === 'rejected');
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => { void loadDashboard(); }, [loadDashboard, refreshVersion]);

  const currency = summary?.currency ?? business?.currency ?? 'INR';
  const timezone = business?.timezone ?? 'Asia/Kolkata';

  const startBill = () => {
    try { sessionStorage.setItem('tallyporter_open_new_bill', '1'); } catch { /* Sales remains available from the next screen. */ }
    navigate('sales');
  };

  return (
    <div className="dashboard-page space-y-6">
      <div className="dashboard-heading flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="dashboard-title text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Your business today</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{business?.name ?? 'Your store'} · A quick look at today</p>
        </div>
        <button type="button" onClick={() => void loadDashboard()} disabled={loading} aria-label="Refresh dashboard"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh
        </button>
      </div>

      {error || contextError ? <ErrorBanner error={error ?? contextError} onRetry={() => void loadDashboard()} /> : null}
      {loading && !summary ? <DataTableSkeleton columns={4} rows={1} /> : summary ? (
        <section aria-label="Today's business summary" className="metric-grid grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400"><span className="metric-icon metric-icon-green"><CircleDollarSign size={19} aria-hidden="true" /></span> Sales today</p>
            <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{formatCurrency(summary.today_sales, currency)}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Sales recorded today</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400"><span className="metric-icon metric-icon-gold"><Trophy size={19} aria-hidden="true" /></span> Most sold today</p>
            <p className="mt-2 text-lg font-bold text-slate-900 dark:text-slate-100">{summary.top_selling_product === undefined ? 'Unavailable' : summary.top_selling_product?.name ?? 'No sales yet'}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {summary.top_selling_product ? `${formatQuantity(summary.top_selling_product.quantity)} ${summary.top_selling_product.unit} sold` : summary.top_selling_product === undefined ? 'Top item data is unavailable' : 'Record a sale to see your top item'}
            </p>
          </div>
          <button type="button" onClick={() => navigate('inventory', { lowStockOnly: true })}
            className="rounded-lg border border-slate-200 bg-white p-5 text-left dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400"><span className="metric-icon metric-icon-blue"><Boxes size={19} aria-hidden="true" /></span> Low stock</p>
            <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">{summary.low_stock_count}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Items that need attention</p>
          </button>
          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400"><span className="metric-icon metric-icon-purple"><TrendingUp size={19} aria-hidden="true" /></span> Estimated profit</p>
            <p className="mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-400">{formatCurrency(summary.gross_profit_estimate, currency)}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{summary.gross_profit_estimate === null ? 'Available after stock costs are set' : 'Estimated profit'}</p>
          </div>
        </section>
      ) : null}

      <section className="dashboard-create rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Create records</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Start a bill or add information to your store.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <button type="button" onClick={dataSourceMode === 'live' && user?.role === 'owner' ? () => navigate('history') : startBill} className="create-action">
            <span className="metric-icon metric-icon-green"><FilePlus2 size={20} aria-hidden="true" /></span>
            <span>{dataSourceMode === 'live' && user?.role === 'owner' ? <><strong>Sales history</strong><small>View sales recorded by your team</small></> : <><strong>Create a bill</strong><small>Record a sale and print a receipt</small></>}</span>
          </button>
          <button type="button" onClick={() => navigate('purchases')} className="create-action">
            <span className="metric-icon metric-icon-gold"><ArrowDownToLine size={20} aria-hidden="true" /></span>
            <span><strong>Add a purchase</strong><small>Record stock from a supplier</small></span>
          </button>
          <button type="button" onClick={() => navigate('products')} className="create-action">
            <span className="metric-icon metric-icon-blue"><PackagePlus size={20} aria-hidden="true" /></span>
            <span><strong>Add a product</strong><small>Keep your product list up to date</small></span>
          </button>
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">GST tax invoices are not available yet. Sale receipts can be printed or saved as PDF.</p>
      </section>

      <section aria-label="Recent transactions" className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Recent activity</h2>
          <button type="button" onClick={() => navigate('history')} className="text-sm font-medium text-emerald-700 dark:text-emerald-400">View sales</button>
        </div>
        {activityUnavailable && <p role="status" className="mt-3 text-sm text-amber-700 dark:text-amber-400">Some recent activity could not be loaded.</p>}
        {loading ? <DataTableSkeleton columns={2} rows={3} /> : activity.length === 0 ? (
          <p className="py-6 text-sm text-slate-500">{activityUnavailable ? 'Try again to load recent activity.' : 'No sales or purchases yet.'}</p>
        ) : <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {activity.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 py-3">
            <span className="flex min-w-0 items-center gap-3">
              <span className={`activity-icon ${item.kind === 'sale' ? 'activity-sale' : 'activity-purchase'}`}>
                {item.kind === 'sale' ? <ReceiptIndianRupee size={17} /> : <ArrowDownToLine size={17} />}
              </span>
              <span><strong className="block text-sm">{item.kind === 'sale' ? 'Sale' : 'Purchase'}</strong>
                <small className="text-slate-500 dark:text-slate-400">{item.detail} · {formatDateTimeIST(item.timestamp, timezone)}</small></span>
            </span>
            <span className="shrink-0 text-sm font-semibold">{item.kind === 'sale' ? '+' : '−'}{formatCurrency(item.total, currency)}</span>
          </div>)}
        </div>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3">
          <div><h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Items to restock</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">The two items most in need of attention.</p></div>
          <button type="button" onClick={() => navigate('inventory', { lowStockOnly: true })} className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">View inventory <ArrowRight size={16} aria-hidden="true" /></button>
        </div>
        {loading ? <DataTableSkeleton columns={3} rows={2} /> : stockUnavailable ? (
          <p role="status" className="py-5 text-sm text-slate-500">Stock information is unavailable right now.</p>
        ) : lowStock.length === 0 ? (
          <p className="flex items-center gap-2 py-5 text-sm text-slate-500"><Boxes size={18} aria-hidden="true" /> Your stock looks good.</p>
        ) : <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {lowStock.map((item) => <div key={item.product_id} className="flex items-center justify-between gap-3 py-3">
            <span className="flex min-w-0 items-center gap-3"><span className="activity-icon activity-warning"><AlertTriangle size={17} aria-hidden="true" /></span>
              <span><strong className="block truncate text-sm">{item.product_name}</strong><small className="text-slate-500">{formatQuantity(item.current_stock)} {item.unit} left · Restock at {formatQuantity(item.reorder_level)}</small></span></span>
            <StockStatusText status={item.stock_status} />
          </div>)}
        </div>}
      </section>
    </div>
  );
}
