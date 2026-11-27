import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ChevronDown, ChevronRight, Download, Plus, Trash2, WifiOff } from 'lucide-react';
import { TallyporterApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import type { PageMeta, Product, Purchase, PurchaseItemInput, Supplier } from '../types/api';
import { downloadCsv } from '../utils/csvExport';
import {
  calculateLineGst,
  sumLineBases,
  formatCurrency,
  formatDateTimeIST,
  formatQuantity,
  isValidMoney,
  isValidQuantity,
  localDateTimeInputToIsoWithOffset,
  multiplyQtyAndMoney,
  parseScaledBigInt,
  sumMoneyStrings,
  toLocalDateTimeInputValue,
} from '../utils/decimal';
import { createIdempotencyKey } from '../utils/idempotency';
import { DataTableSkeleton } from '../components/ui/DataTableSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Pagination } from '../components/ui/Pagination';
import { SlideOver } from '../components/ui/SlideOver';
import { PurchaseDocuments } from '../components/transactions/PurchaseDocuments';

interface DraftPurchaseLine {
  key: string;
  product_id: string;
  quantity: string;
  unit: string;
  unit_cost: string;
  gst_rate: string;
}

export function PurchasesPage() {
  const {
    client,
    business,
    isOnline,
    queueOfflineDraft,
    refreshVersion,
    triggerRefresh,
    notify,
  } = useWorkspace();

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<Purchase[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, page_size: 20, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Create Purchase drawer state
  const [createOpen, setCreateOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [purchasedAt, setPurchasedAt] = useState(() => toLocalDateTimeInputValue());
  const [note, setNote] = useState('');
  const [purchasePayment, setPurchasePayment] = useState('');
  const [lines, setLines] = useState<DraftPurchaseLine[]>([]);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [purchasesRes, suppliersRes, productsRes] = await Promise.all([
        client.listPurchases({
          from: fromDate || undefined,
          to: toDate || undefined,
          page,
          page_size: 20,
        }),
        client.listSuppliers({ page: 1, page_size: 100 }),
        client.listProducts({ page: 1, page_size: 100 }),
      ]);
      setItems(purchasesRes.items);
      setMeta(purchasesRes.meta);
      setSuppliers(suppliersRes.items);
      setProducts(productsRes.items);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [client, fromDate, toDate, page]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshVersion]);

  const supplierMap = Object.fromEntries(suppliers.map((s) => [s.id, s]));
  const productMap = Object.fromEntries(products.map((p) => [p.id, p]));

  const openCreateDrawer = () => {
    const defaultSup = suppliers[0]?.id ?? '';
    const defaultProd = products[0];
    setSupplierId(defaultSup);
    setPurchasedAt(toLocalDateTimeInputValue());
    setNote('');
    setPurchasePayment('');
    setLines([
      {
        key: `line-${Date.now()}`,
        product_id: defaultProd?.id ?? '',
        quantity: '10.000',
        unit: defaultProd?.unit ?? 'kg',
        unit_cost: defaultProd?.selling_price ?? '0.00',
        gst_rate: '',
      },
    ]);
    setFormErrors([]);
    setSubmitError(null);
    idempotencyKeyRef.current = createIdempotencyKey();
    setCreateOpen(true);
  };

  const addLine = () => {
    const defaultProd = products[0];
    setLines((prev) => [
      ...prev,
      {
        key: `line-${Date.now()}-${prev.length}`,
        product_id: defaultProd?.id ?? '',
        quantity: '1.000',
        unit: defaultProd?.unit ?? '',
        unit_cost: defaultProd?.selling_price ?? '',
        gst_rate: '',
      },
    ]);
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const updateLineProduct = (key: string, nextProductId: string) => {
    const prod = productMap[nextProductId];
    setLines((prev) =>
      prev.map((l) =>
        l.key === key
          ? {
              ...l,
              product_id: nextProductId,
              unit: prod?.unit ?? l.unit,
              unit_cost: l.unit_cost || prod?.selling_price || '',
            }
          : l,
      ),
    );
  };

  const updateLineField = (
    key: string,
    field: 'quantity' | 'unit' | 'unit_cost' | 'gst_rate',
    value: string,
  ) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, [field]: value } : l)));
  };

  const validatePurchaseForm = (): PurchaseItemInput[] | null => {
    const errs: string[] = [];

    if (!supplierId) errs.push('Select a supplier.');
    if (!purchasedAt) errs.push('Enter a purchase date and time.');
    if (lines.length === 0) errs.push('Add at least one purchase line item.');

    const payloadItems: PurchaseItemInput[] = [];
    lines.forEach((line, idx) => {
      const rowNum = idx + 1;
      if (!line.product_id) errs.push(`Row ${rowNum}: Select a product.`);
      if (!isValidQuantity(line.quantity) || parseScaledBigInt(line.quantity, 3) <= 0n) {
        errs.push(`Row ${rowNum}: Enter a positive quantity (up to 3 decimals).`);
      }
      if (!line.unit.trim()) errs.push(`Row ${rowNum}: Unit is required.`);
      if (!isValidMoney(line.unit_cost)) {
        errs.push(`Row ${rowNum}: Enter a valid unit cost (up to 2 decimals).`);
      }
      if (line.gst_rate && (!isValidMoney(line.gst_rate) || Number(line.gst_rate) > 100)) errs.push(`Row ${rowNum}: Enter a GST rate from 0 to 100%.`);
      payloadItems.push({
        product_id: line.product_id,
        quantity: line.quantity.trim(),
        unit: line.unit.trim(),
        unit_cost: line.unit_cost.trim(),
        gst_rate: line.gst_rate.trim() || null,
      });
    });

    if (note.trim().length > 500) {
      errs.push('Note must be 500 characters or fewer.');
    }

    setFormErrors(errs);
    return errs.length === 0 ? payloadItems : null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payloadItems = validatePurchaseForm();
    if (!payloadItems) return;

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createIdempotencyKey();
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const created = await client.createPurchase(
        {
          supplier_id: supplierId,
          payment_method: (purchasePayment || null) as Purchase["payment_method"],
          purchased_at: localDateTimeInputToIsoWithOffset(purchasedAt),
          items: payloadItems,
          note: note.trim() ? note.trim() : null,
        },
        idempotencyKeyRef.current,
      );
      idempotencyKeyRef.current = null;
      setCreateOpen(false);
      notify(`Purchase ${created.id} recorded (${formatCurrency(created.total, currency)}) and stock updated.`, 'success');
      triggerRefresh();
    } catch (err) {
      if (err instanceof TallyporterApiError && err.status === 409) {
        idempotencyKeyRef.current = null;
      }
      setSubmitError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveOfflineDraft = () => {
    const payloadItems = validatePurchaseForm();
    if (!payloadItems) return;
    const supName = supplierMap[supplierId]?.name ?? supplierId;
    queueOfflineDraft({
      businessId: business?.id ?? 'default',
      type: 'purchase',
      summary: `Purchase from ${supName} (${payloadItems.length} line item${payloadItems.length === 1 ? '' : 's'})`,
      purchasePayload: {
        supplier_id: supplierId,
        payment_method: (purchasePayment || null) as Purchase["payment_method"],
        purchased_at: localDateTimeInputToIsoWithOffset(purchasedAt),
        items: payloadItems,
        note: note.trim() ? note.trim() : null,
      },
    });
    setCreateOpen(false);
  };

  const currency = business?.currency ?? 'INR';
  const timezone = business?.timezone ?? 'Asia/Kolkata';

  const draftSubtotal = sumMoneyStrings([sumLineBases(lines.map(l => ({quantity: l.quantity, unit_price: l.unit_cost}))), ...lines.map(l => calculateLineGst(l.quantity, l.unit_cost, l.gst_rate || '0'))]);

  const handleExportCsv = () => {
    downloadCsv(
      'tallyporter-purchases.csv',
      ['Purchase ID', 'Supplier', 'Purchased At', 'Line Items', 'Total'],
      items.map((p) => [
        p.id,
        supplierMap[p.supplier_id]?.name ?? p.supplier_id,
        p.purchased_at,
        p.items.length,
        p.total,
      ]),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"><span className="page-icon" aria-hidden="true"><ArrowDownToLine size={21} /></span>
            Purchases
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Record supplier invoices and replenish inventory stock atomically.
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
            onClick={openCreateDrawer}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Record Purchase
          </button>
        </div>
      </div>

      {/* Date Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="pur-from" className="text-xs font-medium text-slate-600 dark:text-slate-300">
            From
          </label>
          <input
            id="pur-from"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums-ledger dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="pur-to" className="text-xs font-medium text-slate-600 dark:text-slate-300">
            To
          </label>
          <input
            id="pur-to"
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums-ledger dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        {fromDate || toDate ? (
          <button
            type="button"
            onClick={() => {
              setFromDate('');
              setToDate('');
              setPage(1);
            }}
            className="text-xs font-medium text-slate-600 underline underline-offset-2 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100 cursor-pointer"
          >
            Clear dates
          </button>
        ) : null}
      </div>

      {error ? <ErrorBanner error={error} onRetry={() => void loadData()} /> : null}

      {loading ? (
        <DataTableSkeleton columns={5} rows={5} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={ArrowDownToLine}
          title={fromDate || toDate ? 'No purchases in selected dates' : 'No purchases recorded yet'}
          description={
            fromDate || toDate
              ? 'Expand or clear the date range to see earlier supplier invoices.'
              : 'Record your first supplier purchase to automatically add stock to inventory.'
          }
          actionLabel={fromDate || toDate ? 'Clear Dates' : 'Record First Purchase'}
          onAction={() => {
            if (fromDate || toDate) {
              setFromDate('');
              setToDate('');
              setPage(1);
            } else {
              openCreateDrawer();
            }
          }}
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                <tr>
                  <th className="w-10 px-4 py-3" aria-label="Expand row" />
                  <th className="px-4 py-3">Purchased At</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3 text-right">Line Items</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((purchase) => {
                  const expanded = Boolean(expandedIds[purchase.id]);
                  const supplierName =
                    supplierMap[purchase.supplier_id]?.name ?? purchase.supplier_id;
                  return (
                    <React.Fragment key={purchase.id}>
                      <tr
                        onClick={() =>
                          setExpandedIds((prev) => ({
                            ...prev,
                            [purchase.id]: !prev[purchase.id],
                          }))
                        }
                        className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-4 py-3 text-slate-400">
                          {expanded ? (
                            <ChevronDown className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                          {formatDateTimeIST(purchase.purchased_at, timezone)}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                          {supplierName}
                          <span className="ml-2 font-mono text-xs font-normal text-slate-400">
                            · {purchase.id}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                          {purchase.items.length}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                          {formatCurrency(purchase.total, currency)}
                        </td>
                      </tr>
                      {expanded ? (
                        <tr className="bg-slate-50/70 dark:bg-slate-800/40">
                          <td colSpan={5} className="px-8 py-3">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                                <tr>
                                  <th className="py-1.5 font-medium">Product</th>
                                  <th className="py-1.5 text-right font-medium">Quantity</th>
                                  <th className="py-1.5 text-right font-medium">Unit Cost</th>
                                  <th className="py-1.5 text-right font-medium">Line Subtotal</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                                {purchase.items.map((line, idx) => (
                                  <tr key={`${purchase.id}-${idx}`}>
                                    <td className="py-2 font-medium text-slate-800 dark:text-slate-200">
                                      {productMap[line.product_id]?.name ?? line.product_id}
                                    </td>
                                    <td className="py-2 text-right text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                                      {formatQuantity(line.quantity)} {line.unit}
                                    </td>
                                    <td className="py-2 text-right text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                                      {formatCurrency(line.unit_cost, currency)}
                                    </td>
                                    <td className="py-2 text-right font-medium text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                                      {formatCurrency(
                                        multiplyQtyAndMoney(line.quantity, line.unit_cost),
                                        currency,
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            <PurchaseDocuments purchaseId={purchase.id} />
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination meta={meta} onPageChange={setPage} />
        </div>
      )}

      {/* Pending Document Upload & Supplier Dues Contract Notice */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <p className="font-semibold text-slate-800 dark:text-slate-200">
          Pending Purchase Capabilities
        </p>
        <p className="mt-1">
          Purchase documents can be attached to a recorded purchase. OCR and purchase-level dues settlement are not yet available.
        </p>
      </div>

      {/* Record Purchase SlideOver */}
      <SlideOver
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Record Supplier Purchase"
        subtitle="Adds stock atomically using decimal-safe quantities and costs."
        widthClass="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {submitError ? <ErrorBanner error={submitError} compact /> : null}

          {formErrors.length > 0 ? (
            <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
              <ul className="list-disc space-y-1 pl-4">
                {formErrors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pur-supplier" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Supplier *
              </label>
              <select
                id="pur-supplier"
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">Select supplier...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pur-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Purchase Date & Time *
              </label>
              <input
                id="pur-date"
                type="datetime-local"
                value={purchasedAt}
                onChange={(e) => setPurchasedAt(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums-ledger focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <label className="block text-sm font-medium">Payment method (optional)<select value={purchasePayment} onChange={e => setPurchasePayment(e.target.value)} className="mt-1 block w-full rounded border border-slate-300 bg-white p-2 text-slate-900"><option value="">Not recorded</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="credit">Credit</option><option value="other">Other</option></select></label>
          {/* Line Items */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Purchase Items
              </h3>
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Line
              </button>
            </div>

            <div className="space-y-2.5">
              {lines.map((line) => (
                <div
                  key={line.key}
                  className="grid gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40 sm:grid-cols-12 sm:items-end"
                >
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Product
                    </label>
                    <select
                      value={line.product_id}
                      onChange={(e) => updateLineProduct(line.key, e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="">Select product...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.unit})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Qty ({line.unit || 'unit'})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={line.quantity}
                      onChange={(e) => updateLineField(line.key, 'quantity', e.target.value)}
                      placeholder="10.000"
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums-ledger dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Unit Cost ({currency})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={line.unit_cost}
                      onChange={(e) => updateLineField(line.key, 'unit_cost', e.target.value)}
                      placeholder="48.00"
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums-ledger dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <label className="block text-xs font-medium sm:col-span-4">GST % (optional)<input value={line.gst_rate} onChange={e => updateLineField(line.key, 'gst_rate', e.target.value)} inputMode="decimal" placeholder="Not recorded" className="mt-1 w-full rounded border border-slate-300 bg-white p-2 text-slate-900" /></label>
                  <div className="flex items-center justify-end sm:col-span-1">
                    <button
                      type="button"
                      onClick={() => removeLine(line.key)}
                      disabled={lines.length <= 1}
                      aria-label="Remove item"
                      className="rounded p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="pur-note" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Note (Optional)
            </label>
            <input
              id="pur-note"
              type="text"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Morning wholesale delivery"
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Estimated Purchase Total (Authoritative total computed on server)
            </span>
            <span className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
              {formatCurrency(draftSubtotal, currency)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              disabled={submitting}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            {!isOnline ? (
              <button
                type="button"
                onClick={handleSaveOfflineDraft}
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
              {submitting ? 'Recording...' : 'Record Purchase'}
            </button>
          </div>
        </form>
      </SlideOver>
    </div>
  );
}
