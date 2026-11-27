import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Search, Truck } from 'lucide-react';
import { TallyporterApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import type { PageMeta, Product, Purchase, Supplier } from '../types/api';
import { downloadCsv } from '../utils/csvExport';
import { formatCurrency, formatDateTimeIST, formatQuantity, isValidMoney, multiplyQtyAndMoney, parseScaledBigInt } from '../utils/decimal';
import { DataTableSkeleton } from '../components/ui/DataTableSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Pagination } from '../components/ui/Pagination';
import { SlideOver } from '../components/ui/SlideOver';

export function SuppliersPage() {
  const { client, business, refreshVersion, triggerRefresh, notify } = useWorkspace();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<Supplier[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, page_size: 20, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  // Add Supplier drawer state
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0.00');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  // Supplier Detail & Purchase Records drawer
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editError, setEditError] = useState<unknown>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [supplierPurchases, setSupplierPurchases] = useState<Purchase[]>([]);
  const [purchaseMeta, setPurchaseMeta] = useState<PageMeta>({ page: 1, page_size: 10, total: 0 });
  const [historyProducts, setHistoryProducts] = useState<Record<string, Product>>({});
  const [purchasesLoading, setPurchasesLoading] = useState(false);
  const [purchasesError, setPurchasesError] = useState<unknown>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await client.listSuppliers({
        search: debouncedSearch || undefined,
        page,
        page_size: 20,
      });
      setItems(res.items);
      setMeta(res.meta);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [client, debouncedSearch, page]);

  useEffect(() => {
    void loadSuppliers();
  }, [loadSuppliers, refreshVersion]);

  const openSupplierDetail = async (supplier: Supplier, historyPage = 1) => {
    setSelectedSupplier(supplier);
    setEditName(supplier.name);
    setEditPhone(supplier.phone ?? '');
    setEditActive(supplier.is_active);
    setEditError(null);
    setSupplierPurchases([]);
    setPurchasesError(null);
    setPurchasesLoading(true);
    try {
      const res = await client.listPurchases({ supplier_id: supplier.id, page: historyPage, page_size: 10 });
      setSupplierPurchases(res.items);
      setPurchaseMeta(res.meta);
      const ids = [...new Set(res.items.flatMap(p => p.items.map(line => line.product_id)))];
      const products = await Promise.all(ids.map(id => client.getProduct(id).catch(() => null)));
      setHistoryProducts(Object.fromEntries(products.filter((p): p is Product => p !== null).map(p => [p.id, p])));
    } catch (err) {
      setPurchasesError(err);
    } finally {
      setPurchasesLoading(false);
    }
  };

  const resetForm = () => {
    setName('');
    setPhone('');
    setOpeningBalance('0.00');
    setFieldErrors({});
    setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};

    if (!name.trim()) {
      errs.name = 'Supplier name is required.';
    } else if (name.trim().length > 120) {
      errs.name = 'Supplier name must be 120 characters or fewer.';
    }

    if (phone.trim().length > 24) {
      errs.phone = 'Phone must be 24 characters or fewer.';
    }

    const bal = openingBalance.trim() || '0.00';
    if (!isValidMoney(bal, true)) {
      errs.opening_balance = 'Enter a valid decimal amount (up to 2 decimal places).';
    }

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const created = await client.createSupplier({
        name: name.trim(),
        phone: phone.trim() ? phone.trim() : null,
        opening_balance: bal,
      });
      setCreateOpen(false);
      resetForm();
      notify(`Added supplier "${created.name}".`, 'success');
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
  const timezone = business?.timezone ?? 'Asia/Kolkata';

  const handleExportCsv = () => {
    downloadCsv(
      'tallyporter-suppliers.csv',
      ['ID', 'Name', 'Phone', 'Opening Balance', 'Active'],
      items.map((s) => [s.id, s.name, s.phone ?? '', s.opening_balance ?? '0.00', s.is_active]),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"><span className="page-icon" aria-hidden="true"><Truck size={21} /></span>
            Suppliers
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Maintain wholesale vendor contacts and opening payable balances.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          <button
            type="button"
            onClick={() => {
              resetForm();
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Supplier
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative w-full sm:max-w-sm">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search suppliers by name or phone..."
          aria-label="Search suppliers"
          className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
      </div>

      {error ? <ErrorBanner error={error} onRetry={() => void loadSuppliers()} /> : null}

      {loading ? (
        <DataTableSkeleton columns={4} rows={5} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={debouncedSearch ? 'No matching suppliers' : 'No suppliers added yet'}
          description={
            debouncedSearch
              ? 'Try another search query.'
              : 'Add wholesalers and distributors to track purchases and payables.'
          }
          actionLabel={debouncedSearch ? 'Clear Search' : 'Add First Supplier'}
          onAction={() => {
            if (debouncedSearch) {
              setSearch('');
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
                  <th className="px-4 py-3">Supplier Name</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3 text-right">Opening Balance</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((sup) => (
                  <tr
                    key={sup.id}
                    onClick={() => void openSupplierDetail(sup)}
                    className="cursor-pointer transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      {sup.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                      {sup.phone || '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                      {formatCurrency(sup.opening_balance ?? '0.00', currency)}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium">
                      {sup.is_active ? (
                        <span className="text-emerald-700 dark:text-emerald-400">Active</span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">Inactive</span>
                      )}
                    </td>
                    <td className="px-4 py-3"><button type="button" onClick={e => { e.stopPropagation(); void openSupplierDetail(sup); }} className="rounded-lg border border-emerald-700 px-3 py-1.5 text-xs font-semibold text-emerald-700">Purchase history</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={meta} onPageChange={setPage} />
        </div>
      )}

      {/* Add Supplier SlideOver */}
      <SlideOver
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Supplier"
        subtitle="Create a supplier ledger entry for purchase tracking."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {submitError ? <ErrorBanner error={submitError} compact /> : null}

          <div>
            <label htmlFor="sup-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Supplier Name *
            </label>
            <input
              id="sup-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rahul Grain Wholesale"
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {fieldErrors.name ? (
              <p className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors.name}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="sup-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Phone Number (Optional)
            </label>
            <input
              id="sup-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98204 51230"
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {fieldErrors.phone ? (
              <p className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors.phone}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="sup-balance" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Opening Balance ({currency})
            </label>
            <input
              id="sup-balance"
              type="text"
              inputMode="decimal"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
              placeholder="0.00"
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums-ledger focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {fieldErrors.opening_balance ? (
              <p className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors.opening_balance}</p>
            ) : null}
          </div>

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
              {submitting ? 'Saving...' : 'Create Supplier'}
            </button>
          </div>
        </form>
      </SlideOver>

      {/* Supplier Detail & Purchase Records SlideOver */}
      <SlideOver
        open={Boolean(selectedSupplier)}
        onClose={() => setSelectedSupplier(null)}
        title={selectedSupplier?.name ?? 'Supplier Details'}
        subtitle={selectedSupplier ? `ID: ${selectedSupplier.id}` : undefined}
      >
        {selectedSupplier ? (
          <div className="space-y-5">
            <form className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-700" onSubmit={async (event) => {
              event.preventDefault();
              if (!editName.trim()) { setEditError(new Error('Supplier name is required.')); return; }
              setEditSaving(true); setEditError(null);
              try {
                const updated = await client.updateSupplier(selectedSupplier.id, { name: editName.trim(), phone: editPhone.trim() || null, is_active: editActive });
                setSelectedSupplier(updated); triggerRefresh(); notify('Supplier updated.', 'success');
              } catch (error) { setEditError(error); } finally { setEditSaving(false); }
            }}>
              <h3 className="font-semibold">Edit supplier</h3>
              <label className="block text-sm">Name<input required maxLength={120} value={editName} onChange={e => setEditName(e.target.value)} className="mt-1 w-full rounded border p-2 text-slate-900" /></label>
              <label className="block text-sm">Phone<input maxLength={24} value={editPhone} onChange={e => setEditPhone(e.target.value)} className="mt-1 w-full rounded border p-2 text-slate-900" /></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editActive} onChange={e => setEditActive(e.target.checked)} /> Active supplier</label>
              {editError ? <ErrorBanner error={editError} compact /> : null}
              <button disabled={editSaving} className="rounded bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{editSaving ? 'Saving…' : 'Save changes'}</button>
            </form>
            <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between px-4 py-3">
                <dt className="text-slate-500 dark:text-slate-400">Phone</dt>
                <dd className="font-mono text-xs text-slate-900 dark:text-slate-100">
                  {selectedSupplier.phone || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <dt className="text-slate-500 dark:text-slate-400">Opening Balance</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                  {formatCurrency(selectedSupplier.opening_balance ?? '0.00', currency)}
                </dd>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">
                  {selectedSupplier.is_active ? 'Active' : 'Inactive'}
                </dd>
              </div>
            </dl>

            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Supplier Purchase Records
              </h3>
              {purchasesLoading ? (
                <div className="h-20 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              ) : purchasesError ? (
                <ErrorBanner error={purchasesError} compact />
              ) : supplierPurchases.length === 0 ? (
                <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  No purchase orders recorded for this supplier yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {supplierPurchases.map(p => {
                    const maximum = p.items.reduce((max, line) => { const value = parseScaledBigInt(multiplyQtyAndMoney(line.quantity, line.unit_cost), 2); return value > max ? value : max; }, 1n);
                    return <article key={p.id} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                      <div className="flex justify-between gap-2"><div><p className="font-mono font-semibold">{p.id}</p><p className="text-slate-500">{formatDateTimeIST(p.purchased_at, timezone)} · {p.items.length} items</p><p className="mt-1">Payment: {p.payment_method ? p.payment_method.toUpperCase() : 'Not recorded'}</p></div><strong>{formatCurrency(p.total, currency)}</strong></div>
                      <div className="mt-3 space-y-3" aria-label="Purchase item cost bar chart">{p.items.map((line, index) => { const amount = multiplyQtyAndMoney(line.quantity, line.unit_cost); const percent = Number(parseScaledBigInt(amount, 2) * 100n / maximum); return <div key={`${line.product_id}-${index}`}><div className="flex justify-between gap-2"><span className="font-medium">{historyProducts[line.product_id]?.name ?? line.product_id}</span><span>{formatCurrency(amount, currency)}</span></div><p className="text-slate-500">{formatQuantity(line.quantity)} {line.unit} × {formatCurrency(line.unit_cost, currency)} · GST {line.gst_rate == null ? 'not recorded' : `${line.gst_rate}% (${formatCurrency(line.tax_amount, currency)})`}</p><div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-emerald-600" style={{width: `${Math.max(percent, percent > 0 ? 4 : 0)}%`}} /></div></div>; })}</div>
                    </article>;
                  })}
                  <Pagination meta={purchaseMeta} onPageChange={next => { if (selectedSupplier) void openSupplierDetail(selectedSupplier, next); }} />
                </div>
              )}
            </div>


          </div>
        ) : null}
      </SlideOver>
    </div>
  );
}
