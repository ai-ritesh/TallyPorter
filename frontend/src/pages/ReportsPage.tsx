import { MonthlyAnalytics } from '../components/analytics/MonthlyAnalytics';
import { RefundRequests } from '../components/reports/RefundRequests';
import { GstSalesSummary } from '../components/reports/GstSalesSummary';
import { FinancialSummary } from '../components/reports/FinancialSummary';
import { ExpensePanel } from '../components/reports/ExpensePanel';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  Lock,
  ReceiptIndianRupee,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { DashboardSummary, InventoryItem, Product, Purchase, Sale } from '../types/api';
import { downloadCsv } from '../utils/csvExport';
import {
  addQuantities,
  formatCurrency,
  formatQuantity,
  getDaysAgoDateInputValue,
  getMonthStartDateInputValue,
  getTodayDateInputValue,
  multiplyQtyAndMoney,
  parseScaledBigInt,
  sumMoneyStrings,
} from '../utils/decimal';
import { DataTableSkeleton } from '../components/ui/DataTableSkeleton';
import { ErrorBanner } from '../components/ui/ErrorBanner';

type ReportRangePreset = '7d' | 'month' | 'all' | 'custom';

interface ProductPerformanceRow {
  productId: string;
  productName: string;
  unit: string;
  quantitySold: string;
  salesRevenue: string;
  saleLinesCount: number;
  currentStock: string;
}

// Fail the entire dataset if a page cannot be fetched: partial totals are misleading.
async function loadAllPages<T>(fetchPage: (page: number) => Promise<{ items: T[]; meta: { total: number } }>): Promise<T[]> {
  const items: T[] = [];
  let page = 1;
  let expected = 0;
  do {
    const result = await fetchPage(page++);
    expected = result.meta.total;
    items.push(...result.items);
    if (!result.items.length && items.length < expected) throw new Error('Could not load every report page. Please retry.');
  } while (items.length < expected);
  return items;
}

const CONTRACT_PENDING_MODULES = [
  {
    id: 'invoicing',
    title: 'Invoicing & GST Billing',
    checklistRef: 'Section 8',
    icon: ReceiptIndianRupee,
    statusLabel: 'Coming later',
    summary:
      'Sequential invoice numbering, customer records, GST tax calculation rules, payment status lifecycle (draft, sent, paid, overdue), and downloadable PDF invoices require new backend endpoints.',
    availableNow:
      'Printable counter receipts for individual recorded sales are available directly on the Sales page.',
    requiredCapabilities: [
      'GET/POST /api/v1/customers and /api/v1/invoices schemas',
      'Sequential server-side invoice number & GST breakup generation',
      'PDF invoice rendering endpoint and payment status transitions',
    ],
  },
  {
    id: 'expenses',
    title: 'Operating Expense Management',
    checklistRef: 'Section 9',
    icon: Wallet,
    statusLabel: 'Coming later',
    summary:
      'Rent, electricity, transport, and staff wage ledgers (amount, category, date, description) with monthly expense totals require a dedicated expenses schema and API contract.',
    availableNow:
      'Supplier stock purchases and inventory adjustments are tracked on Purchases and Inventory.',
    requiredCapabilities: [
      'GET/POST /api/v1/expenses with category filtering and pagination',
      'Server-side monthly expense aggregation for net profit calculation',
    ],
  },
  {
    id: 'financial-intelligence',
    title: 'Financial Intelligence & P&L Statements',
    checklistRef: 'Section 10',
    icon: BarChart3,
    statusLabel: 'Coming later',
    summary:
      'Authoritative revenue, FIFO COGS, net profit, cash-flow tracking, P&L statements, and time-series trend data must be computed by the backend ledger rather than approximated in browser memory.',
    availableNow:
      'Dashboard displays server-computed summary KPIs (when /api/v1/dashboard/summary is available), and this page summarizes loaded transaction pages.',
    requiredCapabilities: [
      'FIFO batch costing engine and COGS ledger on backend',
      'GET /api/v1/reports/pnl, cash-flow, and time-series trend endpoints',
    ],
  },
] as const;

export function ReportsPage() {
  const { client, business, navigate, refreshVersion } = useWorkspace();

  const [preset, setPreset] = useState<ReportRangePreset>('month');
  const [fromDate, setFromDate] = useState<string>(() => getMonthStartDateInputValue());
  const [toDate, setToDate] = useState<string>(() => getTodayDateInputValue());

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [sales, setSales] = useState<Sale[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  const [salesError, setSalesError] = useState<unknown>(null);
  const [purchasesError, setPurchasesError] = useState<unknown>(null);
  const [inventoryError, setInventoryError] = useState<unknown>(null);
  const [productsError, setProductsError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);

  const applyPreset = (next: ReportRangePreset) => {
    setPreset(next);
    const today = getTodayDateInputValue();
    if (next === '7d') {
      setFromDate(getDaysAgoDateInputValue(6));
      setToDate(today);
    } else if (next === 'month') {
      setFromDate(getMonthStartDateInputValue());
      setToDate(today);
    } else if (next === 'all') {
      setFromDate('');
      setToDate('');
    }
  };

  const loadReports = useCallback(async () => {
    setLoading(true);
    setSalesError(null);
    setPurchasesError(null);
    setInventoryError(null);
    setProductsError(null);
    try {
      const txParams = {
        from: fromDate || undefined,
        to: toDate || undefined,
        page: 1,
        page_size: 100,
      };
      const [salesRes, purchasesRes, invRes, prodRes, summaryRes] = await Promise.allSettled([
        loadAllPages((page) => client.listSales({ ...txParams, page })),
        loadAllPages((page) => client.listPurchases({ ...txParams, page })),
        loadAllPages((page) => client.getInventory({ page, page_size: 100 })),
        loadAllPages((page) => client.listProducts({ page, page_size: 100 })),
        client.getDashboardSummary({ from: fromDate || undefined, to: toDate || undefined }),
      ]);

      setSummary(summaryRes.status === 'fulfilled' ? summaryRes.value : null);
      if (salesRes.status === 'fulfilled') {
        setSales(salesRes.value);
      } else {
        setSales([]);
        setSalesError(salesRes.reason);
      }

      if (purchasesRes.status === 'fulfilled') {
        setPurchases(purchasesRes.value);
      } else {
        setPurchases([]);
        setPurchasesError(purchasesRes.reason);
      }

      if (invRes.status === 'fulfilled') {
        setInventory(invRes.value);
      } else {
        setInventory([]);
        setInventoryError(invRes.reason);
      }

      if (prodRes.status === 'fulfilled') {
        setProducts(prodRes.value);
      } else {
        setProducts([]);
        setProductsError(prodRes.reason);
      }
    } finally {
      setLoading(false);
    }
  }, [client, fromDate, toDate]);

  useEffect(() => {
    void loadReports();
  }, [loadReports, refreshVersion]);

  const currency = business?.currency ?? 'INR';

  const chartMetrics = summary ? [
    { label: 'Sales for selected dates', value: summary.month_sales, color: 'bg-emerald-700' },
    { label: 'Stock value', value: summary.inventory_value, color: 'bg-slate-700' },
    { label: 'Estimated profit', value: summary.gross_profit_estimate, color: 'bg-violet-600' },
    { label: 'Owed to suppliers', value: summary.payables, color: 'bg-amber-600' },
    { label: 'Owed by customers', value: summary.receivables, color: 'bg-sky-700' },
  ].filter((metric): metric is typeof metric & { value: string } => metric.value !== null) : [];
  const chartMax = chartMetrics.reduce((max, metric) => {
    const value = parseScaledBigInt(metric.value, 2);
    return value > max ? value : max;
  }, 1n);

  const productMap = useMemo(
    () => Object.fromEntries(products.map((p) => [p.id, p])),
    [products],
  );

  const inventoryMap = useMemo(
    () => Object.fromEntries(inventory.map((i) => [i.product_id, i])),
    [inventory],
  );

  const loadedSalesTotal = useMemo(
    () => sumMoneyStrings(sales.map((s) => s.total)),
    [sales],
  );

  const loadedPurchasesTotal = useMemo(
    () => sumMoneyStrings(purchases.map((p) => p.total)),
    [purchases],
  );

  const loadedInventoryTotal = useMemo(
    () => inventory.some((item) => item.inventory_value === null)
      ? null
      : sumMoneyStrings(inventory.map((item) => item.inventory_value ?? '0')),
    [inventory],
  );

  const paymentBreakdown = useMemo(() => {
    const groups: Record<string, { count: number; total: string }> = {};
    for (const sale of sales) {
      const method = (sale.payment_method || 'other').toLowerCase();
      const prev = groups[method];
      if (!prev) {
        groups[method] = { count: 1, total: sale.total };
      } else {
        groups[method] = {
          count: prev.count + 1,
          total: sumMoneyStrings([prev.total, sale.total]),
        };
      }
    }
    return Object.entries(groups).sort((a, b) => {
      const diff = parseScaledBigInt(b[1].total, 2) - parseScaledBigInt(a[1].total, 2);
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
    });
  }, [sales]);

  const productPerformance = useMemo<ProductPerformanceRow[]>(() => {
    const acc: Record<string, { qty: string; rev: string; lines: number }> = {};

    for (const sale of sales) {
      for (const line of sale.items) {
        const lineRevenue = multiplyQtyAndMoney(line.quantity, line.unit_price);
        const existing = acc[line.product_id];
        if (!existing) {
          acc[line.product_id] = { qty: line.quantity, rev: lineRevenue, lines: 1 };
        } else {
          acc[line.product_id] = {
            qty: addQuantities(existing.qty, line.quantity),
            rev: sumMoneyStrings([existing.rev, lineRevenue]),
            lines: existing.lines + 1,
          };
        }
      }
    }

    const allIds = new Set<string>([
      ...Object.keys(acc),
      ...products.map((p) => p.id),
      ...inventory.map((i) => i.product_id),
    ]);

    const rows: ProductPerformanceRow[] = [];
    for (const id of allIds) {
      const stats = acc[id];
      const prod = productMap[id];
      const inv = inventoryMap[id];
      rows.push({
        productId: id,
        productName: prod?.name ?? inv?.product_name ?? id,
        unit: prod?.unit ?? inv?.unit ?? '',
        quantitySold: stats?.qty ?? '0.000',
        salesRevenue: stats?.rev ?? '0.00',
        saleLinesCount: stats?.lines ?? 0,
        currentStock: inv?.current_stock ?? prod?.current_stock ?? '0.000',
      });
    }

    return rows.sort((a, b) => {
      const diff = parseScaledBigInt(b.salesRevenue, 2) - parseScaledBigInt(a.salesRevenue, 2);
      if (diff !== 0n) return diff > 0n ? 1 : -1;
      return a.productName.localeCompare(b.productName);
    });
  }, [sales, products, inventory, productMap, inventoryMap]);

  const handleExportPerformanceCsv = () => {
    if (loading || salesError || productsError || inventoryError) return;
    downloadCsv(
      `tallyporter-loaded-analytics-${getTodayDateInputValue()}.csv`,
      ['Product ID', 'Product Name', 'Unit', 'Quantity Sold (Loaded)', 'Sales Revenue (Loaded)', 'Sale Line Entries', 'Current Stock'],
      productPerformance.map((row) => [
        row.productId,
        row.productName,
        row.unit,
        row.quantitySold,
        row.salesRevenue,
        row.saleLinesCount,
        row.currentStock,
      ]),
    );
  };

  const firstVisibleError = salesError ?? purchasesError ?? inventoryError ?? productsError;

  return (
    <div className="space-y-6">
      <RefundRequests />
      <MonthlyAnalytics />
      <GstSalesSummary />
      {/* Page Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"><span className="page-icon" aria-hidden="true"><BarChart3 size={21} /></span>
            Reports & Billing
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            See your sales, purchases and expenses in one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            {(
              [
                { id: '7d', label: '7 Days' },
                { id: 'month', label: 'This Month' },
                { id: 'all', label: 'All Loaded' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => applyPreset(opt.id)}
                className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  preset === opt.id
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {preset === 'custom' ? (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Report start date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums-ledger dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                aria-label="Report end date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums-ledger dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          ) : null}

          <button
            type="button"
            onClick={handleExportPerformanceCsv}
            disabled={productPerformance.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => void loadReports()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {/* Explicit Scope Notice */}
      <div className="rounded-lg border border-slate-200 bg-slate-100/70 px-4 py-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          Loaded Register Scope:
        </span>{' '}
        Figures below use all pages loaded for the selected dates. FIFO costing and profit-and-loss reports remain unavailable. Data may change while pages are loading.
      </div>

      {firstVisibleError ? (
        <ErrorBanner error={firstVisibleError} onRetry={() => void loadReports()} compact />
      ) : null}

      <section aria-label="Financial position chart" className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Your numbers</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Available totals for the selected dates.</p>
        {summary ? (
          <div className="mt-5 overflow-x-auto" role="list" aria-label="Financial summary bar chart">
            <div className="flex min-w-[480px] items-end justify-around gap-3 border-b border-slate-200 px-2 pb-2 dark:border-slate-700">
              {chartMetrics.map(metric => {
                const value = parseScaledBigInt(metric.value, 2);
                const percent = value <= 0n ? 0 : Number((value * 100n) / chartMax);
                return <div key={metric.label} role="listitem" className="flex w-28 flex-col items-center text-center">
                  <span className="mb-2 text-xs font-semibold">{formatCurrency(metric.value, currency)}</span>
                  <div className="flex h-44 w-full items-end justify-center rounded-t-xl bg-slate-50 dark:bg-slate-800/50"><div className={`w-12 rounded-t-lg ${metric.color}`} style={{height: `${Math.max(percent, value > 0n ? 4 : 0)}%`}} aria-hidden="true" /></div>
                  <span className="mt-2 text-xs text-slate-500">{metric.label}</span>
                </div>;
              })}
            </div>
          </div>
        ) : <p className="mt-4 text-sm text-slate-500">Summary is unavailable right now.</p>}
      </section>

      {/* Loaded Summary Strip */}
      <section aria-label="Loaded register totals" className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Loaded Sales Turnover ({sales.length} bill{sales.length === 1 ? '' : 's'})
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums-ledger">
            {salesError ? 'Unavailable' : formatCurrency(loadedSalesTotal, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {salesError ? 'Requires GET /api/v1/sales' : 'Sum of loaded sales in date window'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Loaded Purchase Spend ({purchases.length} bill{purchases.length === 1 ? '' : 's'})
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums-ledger">
            {purchasesError ? 'Unavailable' : formatCurrency(loadedPurchasesTotal, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {purchasesError ? 'Requires GET /api/v1/purchases' : 'Sum of loaded supplier restocks'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Loaded Stock Valuation ({inventory.length} SKU{inventory.length === 1 ? '' : 's'})
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400 tabular-nums-ledger">
            {inventoryError ? 'Unavailable' : formatCurrency(loadedInventoryTotal, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {inventoryError ? 'Requires GET /api/v1/inventory' : 'Current on-hand stock snapshot'}
          </p>
        </div>
      </section>

      {/* Product Sales Breakdown & Payment Mix */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section
          aria-label="Product sales breakdown"
          className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-8"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Product Movement &amp; Revenue Breakdown
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Top-selling and zero-movement items across loaded sales and catalog records.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('sales')}
              className="text-xs font-medium text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 whitespace-nowrap cursor-pointer"
            >
              Open Sales Register
            </button>
          </div>

          {loading ? (
            <div className="mt-4">
              <DataTableSkeleton columns={4} rows={5} />
            </div>
          ) : productPerformance.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <FileSpreadsheet className="h-6 w-6 text-slate-400" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                No loaded product analytics available
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Record sales or ensure /api/v1/sales and /api/v1/products are reachable.
              </p>
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300">
                  <tr>
                    <th className="py-2.5 pr-4">Product</th>
                    <th className="py-2.5 px-3 text-right">Qty Sold</th>
                    <th className="py-2.5 px-3 text-right">Loaded Revenue</th>
                    <th className="py-2.5 pl-3 text-right">On Hand</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {productPerformance.map((row) => (
                    <tr key={row.productId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {row.productName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {row.saleLinesCount} sale line{row.saleLinesCount === 1 ? '' : 's'}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-800 dark:text-slate-200 tabular-nums-ledger">
                        {formatQuantity(row.quantitySold)} {row.unit}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                        {formatCurrency(row.salesRevenue, currency)}
                      </td>
                      <td className="py-2.5 pl-3 text-right text-slate-600 dark:text-slate-400 tabular-nums-ledger">
                        {formatQuantity(row.currentStock)} {row.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section
          aria-label="Payment method mix"
          className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4"
        >
          <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Payment Method Breakdown
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Distribution across loaded counter &amp; credit sales.
            </p>
          </div>

          {salesError ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Requires GET /api/v1/sales endpoint.
            </p>
          ) : paymentBreakdown.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No sales in the selected window.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {paymentBreakdown.map(([method, stats]) => (
                <div
                  key={method}
                  className="flex items-center justify-between rounded-md border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/50"
                >
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-900 dark:text-slate-100">
                      {method}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {stats.count} transaction{stats.count === 1 ? '' : 's'}
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                    {formatCurrency(stats.total, currency)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <FinancialSummary />
      <ExpensePanel />
      {/* Contract-Pending Reporting & Accounting Modules */}
      <section aria-label="Contract pending financial modules" className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Coming later
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            These features are still being built.
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {CONTRACT_PENDING_MODULES.filter((mod) => mod.id !== 'expenses').map((mod) => {
            const Icon = mod.icon;
            return (
              <div
                key={mod.id}
                className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {mod.title}
                      </h3>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      {mod.checklistRef}
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {mod.summary}
                  </p>

                  <div className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                    <span className="font-medium text-slate-800 dark:text-slate-100">
                      Available today:{' '}
                    </span>
                    {mod.availableNow}
                  </div>
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    What is needed
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                    {mod.requiredCapabilities.map((cap) => (
                      <li key={cap}>· {cap}</li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
