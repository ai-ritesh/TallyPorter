import { ProductEditor } from '../components/products/ProductEditor';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Boxes, Download, Search, SlidersHorizontal, WifiOff } from 'lucide-react';
import { TallyporterApiError, type StockMovement } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import type { InventoryItem, PageMeta, Product } from '../types/api';
import { downloadCsv } from '../utils/csvExport';
import {
  addQuantities,
  formatCurrency,
  formatQuantity,
  isValidQuantity,
  parseScaledBigInt,
  sumMoneyStrings,
} from '../utils/decimal';
import { createIdempotencyKey } from '../utils/idempotency';
import { DataTableSkeleton } from '../components/ui/DataTableSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Pagination } from '../components/ui/Pagination';
import { SlideOver } from '../components/ui/SlideOver';
import { StockStatusText } from '../components/ui/StatusText';

export function InventoryPage() {
  const {
    client,
    dataSourceMode,
    business,
    isOnline,
    queueOfflineDraft,
    inventoryLowStockFilter,
    setInventoryLowStockFilter,
    refreshVersion,
    triggerRefresh,
    notify,
  } = useWorkspace();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, page_size: 20, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  // Stock adjustment drawer state
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [historyItem, setHistoryItem] = useState<InventoryItem | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [movementMeta, setMovementMeta] = useState<PageMeta>({ page: 1, page_size: 20, total: 0 });
  const [movementError, setMovementError] = useState<unknown>(null);
  const [movementLoading, setMovementLoading] = useState(false);

  const loadMovements = async (item: InventoryItem, page = 1) => {
    setHistoryItem(item); setMovementLoading(true); setMovementError(null);
    try { const result = await client.listStockMovements(item.product_id, page); setMovements(result.items); setMovementMeta(result.meta); }
    catch (error) { setMovements([]); setMovementError(error); }
    finally { setMovementLoading(false); }
  };
  const [adjustItem, setAdjustItem] = useState<InventoryItem | null>(null);
  const [quantityDelta, setQuantityDelta] = useState('');
  const [reason, setReason] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await client.getInventory({
        search: debouncedSearch || undefined,
        page,
        page_size: 20,
        low_stock: inventoryLowStockFilter ? true : undefined,
      });
      setItems(res.items);
      setMeta(res.meta);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [client, debouncedSearch, page, inventoryLowStockFilter]);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory, refreshVersion]);

  const openAdjustment = (item: InventoryItem) => {
    setAdjustItem(item);
    setQuantityDelta('');
    setReason('');
    setFieldErrors({});
    setSubmitError(null);
    idempotencyKeyRef.current = createIdempotencyKey();
  };

  const validateAdjustment = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (!isValidQuantity(quantityDelta, true) || parseScaledBigInt(quantityDelta, 3) === 0n) {
      errs.quantity_delta = 'Enter a non-zero positive or negative quantity (e.g. -2.000 or 5.500).';
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 3 || cleanReason.length > 300) {
      errs.reason = 'Audit reason must be between 3 and 300 characters.';
    }
    setFieldErrors(errs);
    return errs;
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustItem) return;
    if (Object.keys(validateAdjustment()).length > 0) return;

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createIdempotencyKey();
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await client.createInventoryAdjustment(
        {
          product_id: adjustItem.product_id,
          quantity_delta: quantityDelta.trim(),
          reason: reason.trim(),
        },
        idempotencyKeyRef.current,
      );
      notify(
        `Adjustment ${result.id} confirmed (${result.quantity_delta} ${adjustItem.unit}).`,
        'success',
      );
      idempotencyKeyRef.current = null;
      setAdjustItem(null);
      triggerRefresh();
    } catch (err) {
      if (err instanceof TallyporterApiError && err.details.length > 0) {
        const mapped: Record<string, string> = {};
        for (const d of err.details) {
          if (d.field && d.issue) mapped[d.field] = d.issue;
        }
        setFieldErrors((prev) => ({ ...prev, ...mapped }));
      }
      setSubmitError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveOfflineAdjustment = () => {
    if (!adjustItem) return;
    if (Object.keys(validateAdjustment()).length > 0) return;
    queueOfflineDraft({
      businessId: business?.id ?? 'default',
      type: 'inventory_adjustment',
      summary: `Adjust ${adjustItem.product_name} by ${quantityDelta.trim()} ${adjustItem.unit}: ${reason.trim()}`,
      adjustmentPayload: {
        product_id: adjustItem.product_id,
        quantity_delta: quantityDelta.trim(),
        reason: reason.trim(),
      },
    });
    setAdjustItem(null);
  };

  const currency = business?.currency ?? 'INR';
  const pageInventoryValue = items.some((item) => item.inventory_value === null)
    ? null
    : sumMoneyStrings(items.map((item) => item.inventory_value ?? '0'));

  const previewNewStock =
    adjustItem && isValidQuantity(quantityDelta, true)
      ? addQuantities(adjustItem.current_stock, quantityDelta)
      : null;

  const handleExportCsv = () => {
    downloadCsv(
      'tallyporter-inventory.csv',
      ['Product ID', 'Product', 'Unit', 'Current Stock', 'Reorder Level', 'Status', 'Inventory Value'],
      items.map((i) => [
        i.product_id,
        i.product_name,
        i.unit,
        i.current_stock,
        i.reorder_level,
        i.stock_status,
        i.inventory_value,
      ]),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"><span className="page-icon" aria-hidden="true"><Boxes size={21} /></span>
            Inventory
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            See what is in stock and update quantities.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {items.length > 0 ? (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export Page CSV
            </button>
          ) : null}
          {!loading && items.length > 0 ? (
            <div className="text-left sm:text-right">
              <p className="text-xs text-slate-500 dark:text-slate-400">Page Stock Valuation</p>
              <p className="text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                {formatCurrency(pageInventoryValue, currency)}
              </p>
            </div>
          ) : null}
        </div>
      </div>

      {!loading && <section aria-label="Stock overview on this page" className="grid gap-3 sm:grid-cols-3">
        {[['Healthy', items.filter(i => i.stock_status === 'healthy').length, 'bg-emerald-100 text-emerald-900'], ['Low stock', items.filter(i => i.stock_status === 'low').length, 'bg-amber-100 text-amber-900'], ['Out of stock', items.filter(i => i.stock_status === 'out_of_stock').length, 'bg-rose-100 text-rose-900']].map(([label, count, style]) => <div key={label} className={`rounded-2xl p-4 ${style}`}><p className="text-xs font-semibold uppercase tracking-wide">{label}</p><p className="mt-2 text-3xl font-bold">{count}</p><p className="text-xs">items on this page</p></div>)}
      </section>}
      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search inventory items..."
            aria-label="Search inventory"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5 self-start dark:border-slate-700 dark:bg-slate-900 sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setInventoryLowStockFilter(false);
              setPage(1);
            }}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              !inventoryLowStockFilter
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
            }`}
          >
            All Stock
          </button>
          <button
            type="button"
            onClick={() => {
              setInventoryLowStockFilter(true);
              setPage(1);
            }}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              inventoryLowStockFilter
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
            }`}
          >
            Low & Out of Stock
          </button>
        </div>
      </div>

      {error ? <ErrorBanner error={error} onRetry={() => void loadInventory()} /> : null}

      {loading ? (
        <DataTableSkeleton columns={6} rows={6} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title={inventoryLowStockFilter || debouncedSearch ? 'No matching inventory items' : 'Inventory is empty'}
          description={
            inventoryLowStockFilter || debouncedSearch
              ? 'No items match the current search or low-stock filter.'
              : 'Stock balances will appear here once products are added.'
          }
          actionLabel={inventoryLowStockFilter || debouncedSearch ? 'Show All Stock' : undefined}
          onAction={
            inventoryLowStockFilter || debouncedSearch
              ? () => {
                  setSearch('');
                  setInventoryLowStockFilter(false);
                  setPage(1);
                }
              : undefined
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3 text-right">Current Stock</th>
                  <th className="px-4 py-3 text-right">Restock at</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Inventory Value</th>
                  <th className="px-4 py-3 text-right">Adjustment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((item) => (
                  <tr key={item.product_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      {item.product_name}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                      {formatQuantity(item.current_stock)} {item.unit}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-400 tabular-nums-ledger">
                      {formatQuantity(item.reorder_level)} {item.unit}
                    </td>
                    <td className="px-4 py-3">
                      <StockStatusText status={item.stock_status} />
                    </td>
                    <td className="px-4 py-3 text-right text-slate-800 dark:text-slate-200 tabular-nums-ledger">
                      {formatCurrency(item.inventory_value, currency)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openAdjustment(item)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        Adjust Stock
                      </button>
                      <button type="button" onClick={() => { void client.getProduct(item.product_id).then(setEditProduct).catch(err => notify(err instanceof Error ? err.message : 'Could not open product', 'error')); }} className="ml-2 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium">Edit details</button>
                      <button type="button" onClick={() => void loadMovements(item)} className="ml-2 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium">History</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={meta} onPageChange={setPage} />
        </div>
      )}

      {/* Pending Inventory Costing & Movement History Contract Notice */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <p className="font-semibold text-slate-800 dark:text-slate-200">
          Stock Movements, Batches & Costing Policy
        </p>
        <p className="mt-1">
          Stock movements are recorded for purchases, sales and adjustments. FIFO costing,
          stock valuation and stocktake reconciliation are still pending.
        </p>
      </div>

      <SlideOver open={Boolean(historyItem)} onClose={() => setHistoryItem(null)} title="Stock movement history" subtitle={historyItem?.product_name}>
        {dataSourceMode === 'demo' ? <p className="text-sm">Movement history is available with the live API.</p> : movementLoading ? <p>Loading history…</p> : movementError ? <ErrorBanner error={movementError} /> : movements.length === 0 ? <p>No recorded movements for this product.</p> : <div className="space-y-3">{movements.map(m => <div key={m.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div className="flex justify-between gap-3"><strong>{m.reason}</strong><span>{formatQuantity(m.quantity_delta)} {m.unit}</span></div><p className="mt-1 text-xs text-slate-500">{new Date(m.created_at).toLocaleString()}</p></div>)}<Pagination meta={movementMeta} onPageChange={page => { if (historyItem) void loadMovements(historyItem, page); }} /></div>}
      </SlideOver>

      <SlideOver open={Boolean(editProduct)} onClose={() => setEditProduct(null)} title="Edit inventory product" subtitle="Change product details here; use Adjust Stock to correct the quantity.">
        {editProduct && <ProductEditor key={editProduct.id} product={editProduct} onSaved={updated => { setEditProduct(updated); triggerRefresh(); }} />}
      </SlideOver>
      {/* Stock Adjustment SlideOver */}
      <SlideOver
        open={Boolean(adjustItem)}
        onClose={() => setAdjustItem(null)}
        title="Record Stock Adjustment"
        subtitle={
          adjustItem
            ? `${adjustItem.product_name} · Current: ${formatQuantity(adjustItem.current_stock)} ${adjustItem.unit}`
            : undefined
        }
      >
        {adjustItem ? (
          <form onSubmit={handleAdjustSubmit} className="space-y-4">
            {submitError ? <ErrorBanner error={submitError} compact /> : null}

            <div>
              <label htmlFor="adj-delta" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Quantity Delta ({adjustItem.unit}) *
              </label>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Use a negative number to deduct damaged/lost stock (e.g. -2.000), or positive to add found stock.
              </p>
              <input
                id="adj-delta"
                type="text"
                inputMode="decimal"
                value={quantityDelta}
                onChange={(e) => setQuantityDelta(e.target.value)}
                placeholder="-2.000"
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums-ledger focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              {fieldErrors.quantity_delta ? (
                <p className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors.quantity_delta}</p>
              ) : null}
            </div>

            {previewNewStock !== null ? (
              <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/70">
                <span className="text-slate-600 dark:text-slate-300">Projected Stock After Adjustment</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                  {formatQuantity(previewNewStock)} {adjustItem.unit}
                </span>
              </div>
            ) : null}

            <div>
              <label htmlFor="adj-reason" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Audit Reason *
              </label>
              <textarea
                id="adj-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Damaged packaging during unloading"
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              {fieldErrors.reason ? (
                <p className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors.reason}</p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setAdjustItem(null)}
                disabled={submitting}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              {!isOnline ? (
                <button
                  type="button"
                  onClick={handleSaveOfflineAdjustment}
                  className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                  Save Offline Draft
                </button>
              ) : null}
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Saving...' : 'Save Adjustment'}
              </button>
            </div>
          </form>
        ) : null}
      </SlideOver>
    </div>
  );
}
