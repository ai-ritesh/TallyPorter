import { QrScanner } from '../components/qr/QrScanner';
import { RefundRequestForm } from '../components/reports/RefundRequests';
import { QRCodeSVG } from 'qrcode.react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Plus,
  Printer,
  ReceiptIndianRupee,
  Search,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { TallyporterApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import type { PageMeta, PaymentMethod, Product, Sale, SaleItemInput } from '../types/api';
import { downloadCsv } from '../utils/csvExport';
import {
  addQuantities,
  calculateLineGst,
  formatScaledBigInt,
  compareQuantities,
  discountedPrice,
  formatCurrency,
  formatDateTimeIST,
  formatQuantity,
  isValidMoney,
  isValidQuantity,
  localDateTimeInputToIsoWithOffset,
  multiplyQtyAndMoney,
  parseScaledBigInt,
  sumMoneyStrings,
  sumLineBases,
  toLocalDateTimeInputValue,
} from '../utils/decimal';
import { createIdempotencyKey } from '../utils/idempotency';
import { DataTableSkeleton } from '../components/ui/DataTableSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Pagination } from '../components/ui/Pagination';
import { SlideOver } from '../components/ui/SlideOver';
import { PaymentMethodLabel, PaymentStatusLabel } from '../components/ui/StatusText';

interface DraftSaleLine {
  key: string;
  product_id: string;
  quantity: string;
  unit: string;
  unit_price: string;
}

const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'credit', label: 'Credit (Udhar)' },
  { value: 'other', label: 'Other' },
];

export function SalesPage({ historyOnly = false }: { historyOnly?: boolean }) {
  const {
    client,
    user,
    dataSourceMode,
    business,
    isOnline,
    queueOfflineDraft,
    refreshVersion,
    triggerRefresh,
    notify,
    navigate,
  } = useWorkspace();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const readOnly = dataSourceMode === 'live' && user?.role !== 'cashier';
  const [exporting, setExporting] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<Sale[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, page_size: 20, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Create Sale drawer state
  const [createOpen, setCreateOpen] = useState(false);
  const [soldAt, setSoldAt] = useState(() => toLocalDateTimeInputValue());
  const [taxType, setTaxType] = useState<'intra_state' | 'inter_state'>('intra_state');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi');
  const [note, setNote] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [lines, setLines] = useState<DraftSaleLine[]>([]);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  // Printable Receipt SlideOver
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [newReceipt, setNewReceipt] = useState(false);
  const [confirmingPayment, setConfirmingPayment] = useState(false);

  useEffect(() => { const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250); return () => clearTimeout(timer); }, [search]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [salesRes, productsRes] = await Promise.all([
        client.listSales({
          search: debouncedSearch || undefined,
          from: fromDate || undefined,
          to: toDate || undefined,
          page,
          page_size: 20,
        }),
        client.listProducts({ page: 1, page_size: 100 }),
      ]);
      setItems(salesRes.items);
      setMeta(salesRes.meta);
      setProducts(productsRes.items);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [client, fromDate, toDate, page, debouncedSearch]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshVersion]);

  const productMap = Object.fromEntries(products.map((p) => [p.id, p]));

  const openCreateDrawer = () => {
    if (readOnly) return;
    setSoldAt(toLocalDateTimeInputValue());
    setPaymentMethod('upi');
    setTaxType('intra_state');
    setNote('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerGstin('');
    setLines([
      {
        key: `sale-line-${Date.now()}`,
        product_id: '',
        quantity: '1.000',
        unit: '',
        unit_price: '',
      },
    ]);
    setFormErrors([]);
    setSubmitError(null);
    idempotencyKeyRef.current = createIdempotencyKey();
    setCreateOpen(true);
  };

  useEffect(() => {
    try {
      if (!readOnly && sessionStorage.getItem('tallyporter_open_new_bill') === '1') {
        sessionStorage.removeItem('tallyporter_open_new_bill');
        openCreateDrawer();
      }
    } catch {
      // The normal Record Sale button remains available if storage is restricted.
    }
  }, [readOnly]);
  const addLine = () => {
    const defaultProd = products[0];
    setLines((prev) => [
      ...prev,
      {
        key: `sale-line-${Date.now()}-${prev.length}`,
        product_id: defaultProd?.id ?? '',
        quantity: '1.000',
        unit: defaultProd?.unit ?? '',
        unit_price: defaultProd ? discountedPrice(defaultProd.selling_price, defaultProd.discount_rate ?? '0') : '',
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
              unit_price: prod ? discountedPrice(prod.selling_price, prod.discount_rate ?? '0') : l.unit_price,
            }
          : l,
      ),
    );
  };

  const updateLineField = (
    key: string,
    field: 'quantity' | 'unit' | 'unit_price',
    value: string,
  ) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, [field]: value } : l)));
  };

  const scanProduct = async (text: string) => {
    let data: unknown;
    try { if (text.length > 4096) throw new Error(); data = JSON.parse(text); } catch { throw new Error('This is not a Tallyporter product QR code.'); }
    if (!data || typeof data !== 'object' || !('type' in data) || data.type !== 'tallyporter-product' || !('version' in data) || data.version !== 1 || !('id' in data) || typeof data.id !== 'string' || !data.id || data.id.length > 128) throw new Error('This is not a Tallyporter product QR code.');
    const product = await client.getProduct(data.id);
    if (!product.is_active) throw new Error('This product is inactive.');
    setProducts(prev => [...prev.filter(p => p.id !== product.id), product]);
    setLines(prev => {
      const existing = prev.find(line => line.product_id === product.id);
      if (existing) return prev.map(line => line.key === existing.key ? { ...line, quantity: isValidQuantity(line.quantity) ? addQuantities(line.quantity, '1.000') : '1.000', unit: product.unit, unit_price: discountedPrice(product.selling_price, product.discount_rate ?? '0') } : line);
      const blank = prev.find(line => !line.product_id);
      const row = { key: blank?.key ?? `scan-${Date.now()}-${Math.random()}`, product_id: product.id, quantity: '1.000', unit: product.unit, unit_price: discountedPrice(product.selling_price, product.discount_rate ?? '0') };
      return blank ? prev.map(line => line.key === blank.key ? row : line) : [...prev, row];
    });
    notify(`${product.name} added to the sale.`, 'success');
  };

  const validateSaleForm = (): SaleItemInput[] | null => {
    const errs: string[] = [];

    if (customerGstin && !/^[A-Z0-9]{15}$/.test(customerGstin)) errs.push('Customer GST number must contain 15 letters or digits.');
    if (!soldAt) errs.push('Enter a sale date and time.');
    if (lines.length === 0) errs.push('Add at least one item to sell.');

    const payloadItems: SaleItemInput[] = [];
    lines.forEach((line, idx) => {
      const rowNum = idx + 1;
      if (!line.product_id) errs.push(`Row ${rowNum}: Select a product.`);
      if (!isValidQuantity(line.quantity) || parseScaledBigInt(line.quantity, 3) <= 0n) {
        errs.push(`Row ${rowNum}: Enter a positive quantity (up to 3 decimals).`);
      }
      if (!line.unit.trim()) errs.push(`Row ${rowNum}: Unit is required.`);
      if (!isValidMoney(line.unit_price)) {
        errs.push(`Row ${rowNum}: Enter a valid unit price (up to 2 decimals).`);
      }
      payloadItems.push({
        product_id: line.product_id,
        quantity: line.quantity.trim(),
        unit: line.unit.trim(),
        unit_price: line.unit_price.trim(),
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
    if (dataSourceMode === 'live' && paymentMethod === 'upi' && !business?.upi_id) {
      setFormErrors(['The shop has no saved UPI ID. Ask the admin to add it in Settings before confirming a UPI order.']);
      return;
    }
    const payloadItems = validateSaleForm();
    if (!payloadItems) return;

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createIdempotencyKey();
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const created = await client.createSale(
        {
          sold_at: localDateTimeInputToIsoWithOffset(soldAt),
          items: payloadItems,
          payment_method: paymentMethod,
          tax_type: taxType,
          customer_name: customerName.trim() || null,
          customer_phone: customerPhone.trim() || null,
          customer_gstin: customerGstin || null,
          note: note.trim() ? note.trim() : null,
        },
        idempotencyKeyRef.current,
      );
      idempotencyKeyRef.current = null;
      setCreateOpen(false);
      setReceiptSale(created);
      setNewReceipt(true);
      notify(`Sale ${created.id} recorded (${formatCurrency(created.total, currency)}) and stock deducted.`, 'success');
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

  const confirmPaymentReceived = async () => {
    if (!receiptSale || receiptSale.payment_status !== 'pending') return;
    setConfirmingPayment(true);
    try {
      const updated = await client.confirmSalePayment(receiptSale.id);
      setReceiptSale(updated);
      triggerRefresh();
      notify('Payment marked received. The sale status is updated for your admin.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update payment status.', 'error');
    } finally {
      setConfirmingPayment(false);
    }
  };

  const handleSaveOfflineDraft = () => {
    const payloadItems = validateSaleForm();
    if (!payloadItems) return;
    queueOfflineDraft({
      businessId: business?.id ?? 'default',
      type: 'sale',
      summary: `Sale (${paymentMethod.toUpperCase()}) Â· ${payloadItems.length} line item${payloadItems.length === 1 ? '' : 's'}`,
      salePayload: {
        sold_at: localDateTimeInputToIsoWithOffset(soldAt),
        items: payloadItems,
        payment_method: paymentMethod,
        tax_type: taxType,
        customer_name: customerName.trim() || null,
        customer_phone: customerPhone.trim() || null,
        customer_gstin: customerGstin || null,
        note: note.trim() ? note.trim() : null,
      },
    });
    setCreateOpen(false);
  };

  const currency = business?.currency ?? 'INR';
  const timezone = business?.timezone ?? 'Asia/Kolkata';

  const draftSubtotal = sumLineBases(lines);

  const draftTax = sumMoneyStrings(lines.map(l => calculateLineGst(l.quantity, l.unit_price, productMap[l.product_id]?.gst_rate ?? '0')));
  const draftTotal = sumMoneyStrings([draftSubtotal, draftTax]);

  const cashTotal = sumMoneyStrings(
    items.filter((s) => (s.payment_method ?? '').toLowerCase() === 'cash').map((s) => s.total),
  );
  const upiTotal = sumMoneyStrings(
    items.filter((s) => (s.payment_method ?? '').toLowerCase() === 'upi').map((s) => s.total),
  );
  const cardTotal = sumMoneyStrings(
    items.filter((s) => (s.payment_method ?? '').toLowerCase() === 'card').map((s) => s.total),
  );
  const creditTotal = sumMoneyStrings(
    items.filter((s) => (s.payment_method ?? '').toLowerCase() === 'credit').map((s) => s.total),
  );

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      let pageNumber = 1;
      let all: Sale[] = [];
      let total = 0;
      do {
        const result = await client.listSales({ search: debouncedSearch || undefined, from: fromDate || undefined, to: toDate || undefined, page: pageNumber, page_size: 100 });
        all = all.concat(result.items); total = result.meta.total; pageNumber++;
        if (!result.items.length) break;
      } while (all.length < total);
      const safeCell = (value: string | null | undefined) => value && /^[\s]*[=+@-]/.test(value) ? `'${value}` : value ?? '';
      downloadCsv('tallyporter-sales.csv', ['Sale ID', 'Sold At', 'Salesperson', 'Customer', 'Phone', 'Payment Method', 'Items', 'Total'], all.map(s => [safeCell(s.id), s.sold_at, safeCell(s.salesperson_name), safeCell(s.customer_name), safeCell(s.customer_phone), s.payment_method ?? 'other', s.items.length, s.total]));
    } catch (err) { setError(err); }
    finally { setExporting(false); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"><span className="page-icon" aria-hidden="true"><ReceiptIndianRupee size={21} /></span>
            {historyOnly ? 'Sales history' : 'Sales'}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {readOnly ? 'View and export sales recorded by your team.' : historyOnly ? 'Find your recorded sales and print their receipts.' : 'Record a sale and keep track of your bills.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {items.length > 0 ? (
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {exporting ? 'Exporting…' : 'Export matching sales CSV'}
            </button>
          ) : null}
          {!historyOnly && <button type="button" onClick={() => navigate('history')} className="inline-flex items-center gap-2 rounded-md border border-emerald-700 px-4 py-2.5 text-sm font-semibold text-emerald-700"><Search className="h-4 w-4" /> Sales history</button>}
          {!readOnly && <button
            type="button"
            onClick={openCreateDrawer}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Record Sale
          </button>}
        </div>
      </div>

      {/* Payment Breakdown Strip for Loaded Sales */}
      {!loading && items.length > 0 ? (
        <section
          aria-label="Loaded sales payment method breakdown"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          {[
            { label: 'Cash (Loaded Page)', total: cashTotal },
            { label: 'UPI (Loaded Page)', total: upiTotal },
            { label: 'Card (Loaded Page)', total: cardTotal },
            { label: 'Credit / Udhar (Loaded Page)', total: creditTotal },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-lg border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{stat.label}</p>
              <p className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                {formatCurrency(stat.total, currency)}
              </p>
            </div>
          ))}
        </section>
      ) : null}

      <div className="relative max-w-lg"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" aria-hidden="true" /><input type="search" aria-label="Search customer name or phone" placeholder="Search customer name or phone number" value={search} maxLength={120} onChange={e => { setSearch(e.target.value); setPage(1); }} className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" /></div>
      {/* Date Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="sale-from" className="text-xs font-medium text-slate-600 dark:text-slate-300">
            From
          </label>
          <input
            id="sale-from"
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
          <label htmlFor="sale-to" className="text-xs font-medium text-slate-600 dark:text-slate-300">
            To
          </label>
          <input
            id="sale-to"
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
        <DataTableSkeleton columns={6} rows={5} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={ReceiptIndianRupee}
          title={search ? 'No matching sales found' : fromDate || toDate ? 'No sales in selected dates' : 'No sales recorded yet'}
          description={
            search ? 'Try a different customer name or phone number.' : fromDate || toDate
              ? 'Expand or clear the date range to view earlier bills.'
              : readOnly ? 'Sales recorded by your team will appear here.' : 'Record your first counter or UPI sale to start tracking daily revenue.'
          }
          actionLabel={search ? 'Clear Search' : fromDate || toDate ? 'Clear Dates' : readOnly ? undefined : 'Record First Sale'}
          onAction={() => {
            if (search) { setSearch(''); setPage(1); }
            else if (fromDate || toDate) {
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
                  <th className="px-4 py-3">Sold At</th>
                  <th className="px-4 py-3">Bill Reference</th>
                  <th className="px-4 py-3">Customer</th>
                  {readOnly && <th className="px-4 py-3">Salesperson</th>}
                  <th className="px-4 py-3">Payment Method</th>
                  <th className="px-4 py-3">Payment Status</th>
                  <th className="px-4 py-3 text-right">Items</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((sale) => {
                  const expanded = Boolean(expandedIds[sale.id]);
                  return (
                    <React.Fragment key={sale.id}>
                      <tr
                        onClick={() =>
                          setExpandedIds((prev) => ({
                            ...prev,
                            [sale.id]: !prev[sale.id],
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
                          {formatDateTimeIST(sale.sold_at, timezone)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {sale.id}
                        </td>
                        <td className="px-4 py-3 text-xs"><span className="block font-medium">{sale.customer_name || 'Walk-in customer'}</span><span className="text-slate-500">{sale.customer_phone || 'No phone recorded'}</span></td>
                        {readOnly && <td className="px-4 py-3 text-xs">{sale.salesperson_name || 'Not recorded'}</td>}
                        <td className="px-4 py-3">
                          <PaymentMethodLabel method={sale.payment_method} />
                        </td>
                        <td className="px-4 py-3"><PaymentStatusLabel status={sale.payment_status} /></td>
                        <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                          {sale.items.length}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                          {formatCurrency(sale.total, currency)}
                        </td>
                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReceiptSale(sale);
                            setNewReceipt(false);
                          }}
                        >
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Printer className="h-3 w-3" aria-hidden="true" />
                            Receipt
                          </button>
                        </td>
                      </tr>
                      {expanded ? (
                        <tr className="bg-slate-50/70 dark:bg-slate-800/40">
                          <td colSpan={readOnly ? 10 : 9} className="px-8 py-3">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                                <tr>
                                  <th className="py-1.5 font-medium">Product</th>
                                  <th className="py-1.5 text-right font-medium">Quantity</th>
                                  <th className="py-1.5 text-right font-medium">Unit Price</th>
                                  <th className="py-1.5 text-right font-medium">Line Subtotal</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                                {sale.items.map((line, idx) => (
                                  <tr key={`${sale.id}-${idx}`}>
                                    <td className="py-2 font-medium text-slate-800 dark:text-slate-200">
                                      {productMap[line.product_id]?.name ?? line.product_id}
                                    </td>
                                    <td className="py-2 text-right text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                                      {formatQuantity(line.quantity)} {line.unit}
                                    </td>
                                    <td className="py-2 text-right text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                                      {formatCurrency(line.unit_price, currency)}
                                    </td>
                                    <td className="py-2 text-right font-medium text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                                      {formatCurrency(
                                        multiplyQtyAndMoney(line.quantity, line.unit_price),
                                        currency,
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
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

      {/* Printable Transaction Receipt SlideOver */}
      <SlideOver
        open={Boolean(receiptSale)}
        onClose={() => setReceiptSale(null)}
        title="Sales bill"
        subtitle="UPI orders remain pending until the salesperson confirms receipt of payment."
      >
        {receiptSale ? (
          <div className="space-y-4">
            <div className="receipt-print rounded-lg border border-slate-200 bg-white p-5 text-sm dark:border-slate-700 dark:bg-slate-950">
              <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {business?.name ?? 'Retail Store'}
                </p>
                <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">
                  SALES RECEIPT · {receiptSale.id}
                </p>
                <div className="mt-2"><PaymentStatusLabel status={receiptSale.payment_status} /></div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatDateTimeIST(receiptSale.sold_at, timezone)} Â· Payment:{' '}
                  {(receiptSale.payment_method ?? 'other').toUpperCase()}
                </p>
              </div>

              {receiptSale.seller_gstin && <p className="mt-2 text-xs">Seller GSTIN: {receiptSale.seller_gstin}</p>}
              {receiptSale.customer_gstin && <p className="mt-2 text-xs">Customer GSTIN: {receiptSale.customer_gstin}</p>}
              {(receiptSale.customer_name || receiptSale.customer_phone) && (
                <p className="mt-3 text-sm text-slate-700 dark:text-slate-200">
                  Customer: {[receiptSale.customer_name, receiptSale.customer_phone].filter(Boolean).join(' Â· ')}
                </p>
              )}
              <table className="mt-3 w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="py-2 font-medium">Item</th>
                    <th className="py-2 text-right font-medium">Qty</th>
                    <th className="py-2 text-right font-medium">Rate</th>
                    <th className="py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {receiptSale.items.map((line, idx) => (
                    <tr key={`${receiptSale.id}-rcpt-${idx}`}>
                      <td className="py-2 font-medium text-slate-900 dark:text-slate-100">
                        {productMap[line.product_id]?.name ?? line.product_id}
                        {line.gst_rate != null && <div className="text-xs text-slate-500">GST {line.gst_rate}% · {formatCurrency(line.tax_amount, currency)}</div>}
                      </td>
                      <td className="py-2 text-right text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                        {formatQuantity(line.quantity)} {line.unit}
                      </td>
                      <td className="py-2 text-right text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                        {formatCurrency(line.unit_price, currency)}
                      </td>
                      <td className="py-2 text-right font-medium text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                        {formatCurrency(
                          multiplyQtyAndMoney(line.quantity, line.unit_price),
                          currency,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {receiptSale.tax_amount != null && <div className="mt-4 space-y-1 border-t border-slate-200 pt-3 text-xs">
                {receiptSale.tax_type === 'inter_state' ? <p>IGST: {formatCurrency(receiptSale.tax_amount, currency)}</p> : <>
                  <p>CGST: {formatCurrency(formatScaledBigInt((parseScaledBigInt(receiptSale.tax_amount, 2) + 1n) / 2n, 2), currency)}</p>
                  <p>SGST: {formatCurrency(formatScaledBigInt(parseScaledBigInt(receiptSale.tax_amount, 2) / 2n, 2), currency)}</p>
                </>}
                <p>GST total: {formatCurrency(receiptSale.tax_amount, currency)}</p>
              </div>}
              <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-800">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Total</span>
                <span className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                  {formatCurrency(receiptSale.total, currency)}
                </span>
              </div>
              {newReceipt && dataSourceMode === 'live' && currency === 'INR' && business?.upi_id && receiptSale.payment_method === 'upi' && parseScaledBigInt(receiptSale.total, 2) > 0n && (() => {
                const params = new URLSearchParams({ pa: business.upi_id, pn: business.name, am: receiptSale.total, cu: 'INR', tn: `Sale ${receiptSale.id}` });
                const upiUrl = `upi://pay?${params.toString()}`;
                return <div className="mt-5 rounded-lg border border-slate-200 bg-white p-4 text-center text-slate-900"><p className="font-semibold">Scan to pay with any UPI app</p><div className="mt-3 inline-block bg-white p-2"><QRCodeSVG value={upiUrl} size={180} level="M" marginSize={2} /></div><p className="mt-2 text-xs">Pay to {business.upi_id} · {formatCurrency(receiptSale.total, currency)}</p><p className="mt-1 text-xs">Check the payee and amount in the UPI app. Scanning does not verify payment.</p><a href={upiUrl} className="mt-2 inline-block text-xs text-emerald-700 underline print:hidden">Open a UPI app</a>{receiptSale.payment_status === 'pending' && user?.role === 'cashier' && <div className="mt-4 border-t pt-4"><p className="text-xs text-amber-800">After checking that the payment arrived in your UPI app, confirm it below.</p><button type="button" disabled={confirmingPayment} onClick={() => void confirmPaymentReceived()} className="mt-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{confirmingPayment ? 'Updating…' : 'Confirm payment received'}</button></div>}</div>;
              })()}
              {newReceipt && dataSourceMode === 'live' && currency === 'INR' && !business?.upi_id && <p className="mt-4 text-xs text-amber-700">Ask the admin to set the shop UPI ID to enable payment QR codes.</p>}
              <p className="mt-5 text-xs text-slate-500">Sales bill · Not a GST tax invoice.</p>
            </div>

            {dataSourceMode === 'live' && user?.role === 'cashier' && <RefundRequestForm key={receiptSale.id} sale={receiptSale} productNames={Object.fromEntries(Object.entries(productMap).map(([id, product]) => [id, product.name]))} />}
            <div className="flex items-center justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print or save PDF
              </button>
            </div>
          </div>
        ) : null}
      </SlideOver>

      {/* Record Sale SlideOver */}
      <SlideOver
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Record Sale"
        subtitle="Deducts stock atomically using decimal-safe quantities and prices."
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
              <label htmlFor="sale-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Sale Date & Time *
              </label>
              <input
                id="sale-date"
                type="datetime-local"
                value={soldAt}
                onChange={(e) => setSoldAt(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums-ledger focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="sale-payment" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Payment Method
              </label>
              <select
                id="sale-payment"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.value} value={pm.value}>
                    {pm.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Customer name (optional)
              <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} maxLength={120}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
            </label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Customer phone (optional)
              <input type="tel" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} maxLength={24}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
            </label>
          </div>

          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Customer GST number (optional)
            <input value={customerGstin} onChange={e => setCustomerGstin(e.target.value.toUpperCase())} maxLength={15} className="mt-1 block w-full rounded-md border border-slate-300 bg-white p-2 text-slate-900" />
          </label>
          <label className="block text-sm font-medium">Type of sale
            <select value={taxType} onChange={e => setTaxType(e.target.value as 'intra_state' | 'inter_state')} className="mt-1 block w-full rounded-md border border-slate-300 bg-white p-2 text-slate-900">
              <option value="intra_state">Same state — CGST + SGST</option>
              <option value="inter_state">Different state — IGST</option>
            </select>
          </label>
          <QrScanner onScan={scanProduct} />
          {/* Line Items */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Billed Items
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
              {lines.map((line) => {
                const selectedProd = productMap[line.product_id];
                const exceedsStock =
                  selectedProd &&
                  isValidQuantity(line.quantity) &&
                  compareQuantities(selectedProd.current_stock, line.quantity) < 0;

                return (
                  <div
                    key={line.key}
                    className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    {selectedProd && <p className="text-xs text-slate-500">GST {selectedProd.gst_rate ?? "0"}% · {formatCurrency(calculateLineGst(line.quantity, line.unit_price, selectedProd.gst_rate ?? "0"), currency)}</p>}
                    {selectedProd?.expiry_date && <p className="text-xs text-amber-700">Expiry: {selectedProd.expiry_date}</p>}
                    <div className="grid gap-2.5 sm:grid-cols-12 sm:items-end">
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
                              {p.name} ({formatQuantity(p.current_stock)} {p.unit} left)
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
                          placeholder="1.000"
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums-ledger dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Unit Price ({currency})
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={line.unit_price}
                          readOnly={dataSourceMode === "live" && user?.role === "cashier"}
                          onChange={(e) => updateLineField(line.key, 'unit_price', e.target.value)}
                          placeholder="60.00"
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums-ledger dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>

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

                    {exceedsStock ? (
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        Available stock is {formatQuantity(selectedProd.current_stock)}{' '}
                        {selectedProd.unit}. Server may reject insufficient stock.
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="sale-note" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Note (Optional)
            </label>
            <input
              id="sale-note"
              type="text"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Walk-in customer bill"
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Estimated total (includes GST)
            </span>
            <span className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
              {formatCurrency(draftTotal, currency)}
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
                {submitting ? 'Confirming order…' : paymentMethod === 'upi' ? 'Confirm order & create UPI QR' : 'Confirm order'}
            </button>
          </div>
        </form>
      </SlideOver>
    </div>
  );
}
