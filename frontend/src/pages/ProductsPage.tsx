import { ProductEditor } from '../components/products/ProductEditor';
import { ProductQrCode } from '../components/qr/ProductQrCode';
import { printBulkProductQrLabels } from '../components/qr/BulkProductQrLabels';
import React, { useCallback, useEffect, useState } from 'react';
import { CheckSquare, Download, Package, Plus, Printer, Search } from 'lucide-react';
import { TallyporterApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import type { PageMeta, Product } from '../types/api';
import { downloadCsv } from '../utils/csvExport';
import {
  formatCurrency,
  formatQuantity,
  isValidMoney,
  isValidQuantity,
  parseScaledBigInt,
} from '../utils/decimal';
import { DataTableSkeleton } from '../components/ui/DataTableSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Pagination } from '../components/ui/Pagination';
import { SlideOver } from '../components/ui/SlideOver';
import { StockStatusText } from '../components/ui/StatusText';

const COMMON_UNITS = ['kg', 'litre', 'pack', 'piece', 'bag', 'box'];

export function ProductsPage() {
  const { client, business, refreshVersion, triggerRefresh, notify } = useWorkspace();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<Product[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, page_size: 20, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [selectedQrProducts, setSelectedQrProducts] = useState<Map<string, Product>>(new Map());
  const [loadingAllForQr, setLoadingAllForQr] = useState(false);

  // Add Product drawer state
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [gstRate, setGstRate] = useState('0');
  const [discountRate, setDiscountRate] = useState('0');
  const [unit, setUnit] = useState('kg');
  const [sellingPrice, setSellingPrice] = useState('');
  const [reorderLevel, setReorderLevel] = useState('10.000');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  // Product detail drawer state
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<unknown>(null);
  const [editGst, setEditGst] = useState('0');
  const [gstError, setGstError] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await client.listProducts({
        search: debouncedSearch || undefined,
        page,
        page_size: 20,
        low_stock: lowStockOnly ? true : undefined,
      });
      setItems(res.items);
      setMeta(res.meta);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [client, debouncedSearch, page, lowStockOnly]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts, refreshVersion]);

  const openDetail = async (productId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setSelectedProduct(null);
    try {
      const detail = await client.getProduct(productId);
      setSelectedProduct(detail);
      setEditGst(detail.gst_rate ?? "0");
      setGstError("");
    } catch (err) {
      setDetailError(err);
    } finally {
      setDetailLoading(false);
    }
  };

  const resetForm = () => {
    setName('');
    setSku('');
    setExpiryDate('');
    setGstRate('0');
    setDiscountRate('0');
    setUnit('kg');
    setSellingPrice('');
    setReorderLevel('10.000');
    setFieldErrors({});
    setSubmitError(null);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};

    if (!name.trim()) {
      errs.name = 'Product name is required.';
    } else if (name.trim().length > 120) {
      errs.name = 'Product name must be 120 characters or fewer.';
    }

    if (sku.trim().length > 64) {
      errs.sku = 'SKU must be 64 characters or fewer.';
    }

    if (!unit.trim()) {
      errs.unit = 'Canonical unit is required (e.g. kg, litre, pack).';
    } else if (unit.trim().length > 24) {
      errs.unit = 'Unit must be 24 characters or fewer.';
    }

    if (!isValidMoney(discountRate) || Number(discountRate) > 100) errs.discount_rate = "Enter a discount between 0 and 100%.";
    if (!isValidMoney(gstRate) || Number(gstRate) > 100) errs.gst_rate = "Enter a GST rate between 0 and 100%.";

    if (!isValidMoney(sellingPrice)) {
      errs.selling_price = 'Enter a valid decimal price with up to 2 decimal places (e.g. 85.00).';
    }

    if (!isValidQuantity(reorderLevel)) {
      errs.reorder_level = 'Enter a valid non-negative quantity with up to 3 decimals (e.g. 5.000).';
    }

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const created = await client.createProduct({
        name: name.trim(),
        expiry_date: expiryDate || null,
        gst_rate: gstRate,
        discount_rate: discountRate,
        sku: sku.trim() ? sku.trim() : null,
        unit: unit.trim(),
        selling_price: sellingPrice.trim(),
        reorder_level: reorderLevel.trim(),
      });
      setCreateOpen(false);
      resetForm();
      setDetailError(null);
      setSelectedProduct(created);
      setEditGst(created.gst_rate ?? "0");
      setGstError("");
      setDetailOpen(true);
      notify(`Added product "${created.name}".`, 'success');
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

  const currency = business?.currency ?? 'INR';

  const selectedProductIds = new Set(selectedQrProducts.keys());
  const selectedProducts = Array.from(selectedQrProducts.values());
  const allVisibleSelected = items.length > 0 && items.every((product) => selectedProductIds.has(product.id));

  const toggleProductSelection = (productId: string) => {
    setSelectedQrProducts((previous) => {
      const next = new Map(previous);
      const product = items.find((item) => item.id === productId);
      if (next.has(productId)) next.delete(productId);
      else if (product) next.set(productId, product);
      return next;
    });
  };

  const toggleVisibleProducts = () => {
    setSelectedQrProducts((previous) => {
      const next = new Map(previous);
      if (allVisibleSelected) items.forEach((product) => next.delete(product.id));
      else items.forEach((product) => next.set(product.id, product));
      return next;
    });
  };

  const selectAllMatchingForQr = async () => {
    setLoadingAllForQr(true);
    try {
      const result = await client.listProducts({
        search: debouncedSearch || undefined,
        page: 1,
        page_size: 100,
        low_stock: lowStockOnly ? true : undefined,
      });
      setSelectedQrProducts(new Map(result.items.map((product) => [product.id, product])));
      notify(`${result.items.length} products selected for QR labels.`, 'success');
    } catch (err) {
      setError(err);
    } finally {
      setLoadingAllForQr(false);
    }
  };

  const getProductStatus = (p: Product) => {
    const stock = parseScaledBigInt(p.current_stock, 3);
    if (stock <= 0n) return 'out_of_stock' as const;
    const reorder = parseScaledBigInt(p.reorder_level, 3);
    if (stock <= reorder) return 'low' as const;
    return 'healthy' as const;
  };

  const handleExportCsv = () => {
    downloadCsv(
      'tallyporter-products.csv',
      ['ID', 'Name', 'SKU', 'Unit', 'Selling Price', 'Current Stock', 'Reorder Level', 'Active'],
      items.map((p) => [
        p.id,
        p.name,
        p.sku ?? '',
        p.unit,
        p.selling_price,
        p.current_stock,
        p.reorder_level,
        p.is_active,
      ]),
    );
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"><span className="page-icon" aria-hidden="true"><Package size={21} /></span>
            Products
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage store catalog, canonical units, selling prices, and reorder thresholds.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedQrProducts.size > 0 ? (
            <>
              <button
                type="button"
                onClick={() => printBulkProductQrLabels(selectedProducts)}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print {selectedQrProducts.size} QR labels
              </button>
              <button
                type="button"
                onClick={() => void selectAllMatchingForQr()}
                disabled={loadingAllForQr}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-950"
              >
                <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                {loadingAllForQr ? 'Selecting...' : 'Select all matching'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedQrProducts(new Map())}
                className="rounded-md px-2 py-2 text-xs text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              >
                Clear
              </button>
            </>
          ) : null}
          {items.length > 0 ? (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export Page CSV
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              resetForm();
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Product
          </button>
        </div>
      </div>

      {!loading && <section aria-label="Product overview" className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-emerald-800 p-4 text-white"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-100">Matching products</p><p className="mt-2 text-3xl font-bold">{meta.total}</p><p className="text-xs text-emerald-100">in this search</p></div>
        <div className="rounded-2xl bg-sky-100 p-4 text-sky-950"><p className="text-xs font-semibold uppercase tracking-wide">GST rated</p><p className="mt-2 text-3xl font-bold">{items.filter(p => Number(p.gst_rate ?? 0) > 0).length}</p><p className="text-xs">on this page</p></div>
        <div className="rounded-2xl bg-amber-100 p-4 text-amber-950"><p className="text-xs font-semibold uppercase tracking-wide">Discounted</p><p className="mt-2 text-3xl font-bold">{items.filter(p => Number(p.discount_rate ?? 0) > 0).length}</p><p className="text-xs">on this page</p></div>
      </section>}
      {/* Filter Bar */}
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
            placeholder="Search by product name or SKU..."
            aria-label="Search products"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5 self-start dark:border-slate-700 dark:bg-slate-900 sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setLowStockOnly(false);
              setPage(1);
            }}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              !lowStockOnly
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
            }`}
          >
            All Products
          </button>
          <button
            type="button"
            onClick={() => {
              setLowStockOnly(true);
              setPage(1);
            }}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              lowStockOnly
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
            }`}
          >
            Low Stock Only
          </button>
        </div>
      </div>

      {error ? <ErrorBanner error={error} onRetry={() => void loadProducts()} /> : null}

      {/* Table / Loading / Empty */}
      {loading ? (
        <DataTableSkeleton columns={7} rows={6} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Package}
          title={debouncedSearch || lowStockOnly ? 'No matching products' : 'No products added yet'}
          description={
            debouncedSearch || lowStockOnly
              ? 'Try clearing your search query or switching back to all products.'
              : 'Add your first retail SKU with its canonical unit, selling price, and reorder level.'
          }
          actionLabel={debouncedSearch || lowStockOnly ? 'Reset Filters' : 'Add First Product'}
          onAction={() => {
            if (debouncedSearch || lowStockOnly) {
              setSearch('');
              setLowStockOnly(false);
              setPage(1);
            } else {
              resetForm();
              setCreateOpen(true);
            }
          }}
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                <tr>
                  <th className="w-12 px-4 py-3">
                    <input type="checkbox" checked={allVisibleSelected} onChange={toggleVisibleProducts} aria-label="Select visible products for QR labels" />
                  </th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Product code</th>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3 text-right">Selling Price</th>
                  <th className="px-4 py-3 text-right">Current Stock</th>
                  <th className="px-4 py-3 text-right">Restock at</th>
                  <th className="px-4 py-3">Stock Health</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((product) => (
                  <tr
                    key={product.id}
                    onClick={() => void openDetail(product.id)}
                    className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <td className="px-4 py-3" onClick={(event) => event.stopPropagation()}>
                      <input type="checkbox" checked={selectedProductIds.has(product.id)} onChange={() => toggleProductSelection(product.id)} aria-label={`Select ${product.name} for QR labels`} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {product.name}
                      </span>
                      {!product.is_active ? (
                        <span className="ml-2 text-xs text-slate-400">· Inactive</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {product.sku || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{product.unit}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                      {formatCurrency(product.selling_price, currency)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-800 dark:text-slate-200 tabular-nums-ledger">
                      {formatQuantity(product.current_stock)} {product.unit}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-400 tabular-nums-ledger">
                      {formatQuantity(product.reorder_level)} {product.unit}
                    </td>
                    <td className="px-4 py-3">
                      <StockStatusText status={getProductStatus(product)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={meta} onPageChange={setPage} />
        </div>
      )}

      {/* Add Product SlideOver */}
      <SlideOver
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Product"
        subtitle="Creates a product record using exact decimal strings."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {submitError ? <ErrorBanner error={submitError} compact /> : null}

          <div>
            <label htmlFor="prod-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Product Name *
            </label>
            <input
              id="prod-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Basmati Rice"
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {fieldErrors.name ? (
              <p className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors.name}</p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prod-sku" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Product code (optional)
              </label>
              <input
                id="prod-sku"
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="e.g. RICE-002"
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              {fieldErrors.sku ? (
                <p className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors.sku}</p>
              ) : null}
            </div>

            <div>
              <label htmlFor="prod-unit" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Canonical Unit *
              </label>
              <input
                id="prod-unit"
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="kg, litre, pack..."
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {COMMON_UNITS.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUnit(u)}
                    className={`rounded border px-2 py-0.5 text-xs transition-colors cursor-pointer ${
                      unit === u
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
              {fieldErrors.unit ? (
                <p className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors.unit}</p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prod-price" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Selling price before GST ({currency}) *
              </label>
              <input
                id="prod-price"
                type="text"
                inputMode="decimal"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="85.00"
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums-ledger focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              {fieldErrors.selling_price ? (
                <p className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors.selling_price}</p>
              ) : null}
            </div>

            <div>
              <label htmlFor="prod-reorder" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Restock at ({unit || 'unit'}) *
              </label>
              <input
                id="prod-reorder"
                type="text"
                inputMode="decimal"
                value={reorderLevel}
                onChange={(e) => setReorderLevel(e.target.value)}
                placeholder="5.000"
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums-ledger focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              {fieldErrors.reorder_level ? (
                <p className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors.reorder_level}</p>
              ) : null}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <label htmlFor="product-gst" className="block text-sm font-semibold">GST rate (%)</label>
            <p className="my-1 text-xs text-slate-500">Applied on top of the selling price. Choose a rate or enter your own.</p>
            <div className="flex flex-wrap gap-2">{['0', '3', '5', '12', '18', '28'].map(rate => <button key={rate} type="button" onClick={() => setGstRate(rate)} className={`rounded border px-3 py-1 text-sm ${gstRate === rate ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300'}`}>{rate}%</button>)}</div>
            <input id="product-gst" value={gstRate} onChange={e => setGstRate(e.target.value)} inputMode="decimal" className="mt-2 w-32 rounded border border-slate-300 bg-white p-2 text-sm text-slate-900" aria-describedby="product-gst-error" />
            {fieldErrors.gst_rate && <p id="product-gst-error" className="text-xs text-red-700">{fieldErrors.gst_rate}</p>}
          </div>
          <label className="block text-xs font-semibold">Discount (%)<input value={discountRate} onChange={e => setDiscountRate(e.target.value)} inputMode="decimal" className="mt-1 block w-full rounded-md border border-slate-300 bg-white p-2 text-slate-900" />{fieldErrors.discount_rate && <span className="text-red-700">{fieldErrors.discount_rate}</span>}</label>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">Expiry date (optional)
            <input type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} className="mt-1 block w-full rounded-md border border-slate-300 bg-white p-2 text-sm text-slate-900" />
          </label>
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              disabled={submitting}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Saving...' : 'Create Product'}
            </button>
          </div>
        </form>
      </SlideOver>

      {/* Product Detail SlideOver */}
      <SlideOver
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={selectedProduct?.name ?? 'Product Details'}
        subtitle={selectedProduct ? `ID: ${selectedProduct.id}` : undefined}
      >
        {detailLoading ? (
          <div className="space-y-3">
            <div className="h-5 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-24 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          </div>
        ) : detailError ? (
          <ErrorBanner error={detailError} compact />
        ) : selectedProduct ? (
          <div className="space-y-5">
            <ProductQrCode product={selectedProduct} />
            <ProductEditor key={selectedProduct.id} product={selectedProduct} onSaved={setSelectedProduct} />
            <form className="rounded-lg border border-slate-200 p-3" onSubmit={async e => {
              e.preventDefault();
              if (!isValidMoney(editGst) || Number(editGst) > 100) { setGstError('Enter a rate between 0 and 100%.'); return; }
              try { const updated = await client.updateProductGst(selectedProduct.id, editGst); setSelectedProduct(updated); setGstError(''); triggerRefresh(); notify('GST rate updated for future sales.', 'success'); }
              catch (error) { setGstError(error instanceof Error ? error.message : 'Could not update GST rate.'); }
            }}><label className="text-sm font-medium">GST rate for future sales (%) <input value={editGst} onChange={e => setEditGst(e.target.value)} inputMode="decimal" className="ml-2 w-24 rounded border border-slate-300 bg-white p-2 text-slate-900" /></label>
              <button className="ml-2 rounded bg-emerald-700 px-3 py-2 text-sm text-white">Save rate</button>{gstError && <p role="alert" className="text-xs text-red-700">{gstError}</p>}</form>
            <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between px-4 py-3">
                <dt className="text-slate-500 dark:text-slate-400">Product code</dt>
                <dd className="font-mono text-xs text-slate-900 dark:text-slate-100">
                  {selectedProduct.sku || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <dt className="text-slate-500 dark:text-slate-400">Canonical Unit</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">
                  {selectedProduct.unit}
                </dd>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <dt className="text-slate-500 dark:text-slate-400">Selling Price</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                  {formatCurrency(selectedProduct.selling_price, currency)}
                </dd>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <dt className="text-slate-500 dark:text-slate-400">Current Stock</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                  {formatQuantity(selectedProduct.current_stock)} {selectedProduct.unit}
                </dd>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <dt className="text-slate-500 dark:text-slate-400">Restock at</dt>
                <dd className="text-slate-800 dark:text-slate-200 tabular-nums-ledger">
                  {formatQuantity(selectedProduct.reorder_level)} {selectedProduct.unit}
                </dd>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                <dd>
                  <StockStatusText status={getProductStatus(selectedProduct)} />
                </dd>
              </div>
            </dl>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              <p className="font-semibold text-slate-800 dark:text-slate-100">
                Pending Product Contract Capabilities
              </p>
              <p className="mt-1">
                Editing product details, product categories, and deactivating/deleting SKUs require
                agreed <code className="font-mono">PATCH /api/v1/products/{'{product_id}'}</code>,{' '}
                <code className="font-mono">DELETE /api/v1/products/{'{product_id}'}</code>, and category
                fields in <code className="font-mono">contracts/openapi.yaml</code>.
              </p>
            </div>
          </div>
        ) : null}
      </SlideOver>
    </div>
  );
}
