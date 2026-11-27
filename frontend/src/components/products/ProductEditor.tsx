import { useState } from 'react';
import type { Product } from '../../types/api';
import { useWorkspace } from '../../context/WorkspaceContext';
import { discountedPrice, formatCurrency, isValidMoney, isValidQuantity } from '../../utils/decimal';

export function ProductEditor({ product, onSaved }: { product: Product; onSaved: (p: Product) => void }) {
  const { client, triggerRefresh, notify, business } = useWorkspace();
  const [form, setForm] = useState({ name: product.name, sku: product.sku ?? '', unit: product.unit, selling_price: product.selling_price, reorder_level: product.reorder_level, gst_rate: product.gst_rate ?? '0', discount_rate: product.discount_rate ?? '0', expiry_date: product.expiry_date ?? '', is_active: product.is_active });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fields = [ ['name','Name'], ['sku','Product code'], ['unit','Unit'], ['selling_price','Price before GST'], ['reorder_level','Restock level'], ['gst_rate','GST %'], ['discount_rate','Discount %'], ['expiry_date','Expiry date'] ] as const;
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setError('');
    if (!form.name.trim() || !form.unit.trim() || !isValidMoney(form.selling_price) || !isValidQuantity(form.reorder_level) || !isValidMoney(form.gst_rate) || !isValidMoney(form.discount_rate) || Number(form.gst_rate) > 100 || Number(form.discount_rate) > 100) { setError('Check the product details and enter rates from 0 to 100.'); return; }
    setBusy(true);
    try { const updated = await client.updateProduct(product.id, { ...form, name: form.name.trim(), unit: form.unit.trim(), sku: form.sku || null, expiry_date: form.expiry_date || null }); onSaved(updated); triggerRefresh(); notify('Product updated.', 'success'); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not update product.'); }
    finally { setBusy(false); }
  };
  return <form onSubmit={save} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"><h3 className="font-semibold">Edit product</h3><p className="mt-1 text-xs text-slate-500">Discount is applied before GST on future sales.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">{fields.map(([key, label]) => <label key={key} className="text-xs font-medium">{label}<input type={key === 'expiry_date' ? 'date' : 'text'} value={form[key]} onChange={e => setForm({...form, [key]: e.target.value})} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900" /></label>)}</div>
    <p className="mt-3 text-sm">Discounted price before GST: <strong>{formatCurrency(discountedPrice(form.selling_price, form.discount_rate), business?.currency)}</strong></p>
    <label className="mt-3 flex gap-2 text-sm"><input type="checkbox" checked={form.is_active} onChange={e => setForm({...form,is_active:e.target.checked})} /> Active product</label>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    <button disabled={busy} className="mt-3 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save product'}</button>
  </form>;
}
