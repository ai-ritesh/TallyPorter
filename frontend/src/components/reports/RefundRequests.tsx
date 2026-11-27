import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { getApiBaseUrl } from '../../api/client';
import { useWorkspace } from '../../context/WorkspaceContext';
import { createIdempotencyKey } from '../../utils/idempotency';
import { QrScanner } from '../qr/QrScanner';
import type { Sale } from '../../types/api';

type RequestRow = { id: string; sale_id: string; product_id: string; product_name: string; unit: string; quantity: string; reason: string; status: string };

async function api(token: string, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers); headers.set('Authorization', `Bearer ${token}`); headers.set('Content-Type', 'application/json');
  const response = await fetch(`${getApiBaseUrl()}${path}`, { ...init, headers });
  const data = await response.json();
  if (!response.ok || !data.success) throw new Error(data.error?.message || 'Request failed');
  return data;
}

export function RefundRequestForm({ sale, productNames }: { sale: Sale; productNames: Record<string, string> }) {
  const { authToken, client } = useWorkspace();
  const [product, setProduct] = useState(''); const [quantity, setQuantity] = useState('1'); const [reason, setReason] = useState('');
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false); const key = useRef(createIdempotencyKey());
  async function scan(text: string) {
    let value: { type?: string; version?: number; id?: string };
    try { value = JSON.parse(text); } catch { throw new Error('Not a Tallyporter product QR.'); }
    if (value.type !== 'tallyporter-product' || value.version !== 1 || typeof value.id !== 'string' || !sale.items.some(item => item.product_id === value.id)) throw new Error('This product is not on this sale.');
    const item = await client.getProduct(value.id); setProduct(item.id);
  }
  async function submit(e: FormEvent) {
    e.preventDefault(); if (!authToken || !product) return; setBusy(true); setMessage('');
    try { await api(authToken, '/api/v1/refund-requests', { method: 'POST', headers: { 'Idempotency-Key': key.current }, body: JSON.stringify({ sale_id: sale.id, product_id: product, quantity, reason }) }); setMessage('Request sent to the admin. No money has been returned and stock has not changed.'); key.current = createIdempotencyKey(); }
    catch (err) { setMessage(err instanceof Error ? err.message : 'Unable to send request'); } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="mt-4 space-y-3 rounded-lg border p-4 print:hidden"><h3 className="font-semibold">Request a return</h3><p className="text-xs text-slate-500">Scan a product from this sale, or choose it below. The admin will review the request.</p><QrScanner onScan={scan}/><select required value={product} onChange={e => setProduct(e.target.value)} className="w-full rounded border p-2 text-slate-900"><option value="">Choose product</option>{sale.items.map((item, i) => <option key={i} value={item.product_id}>{productNames[item.product_id] ?? item.product_id} · {item.quantity} {item.unit}</option>)}</select><label className="block text-xs">Quantity<input required value={quantity} onChange={e => setQuantity(e.target.value)} pattern="[0-9]+(\.[0-9]{1,3})?" className="mt-1 block rounded border p-2 text-slate-900" /></label><label className="block text-xs">Reason<input required minLength={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} className="mt-1 block w-full rounded border p-2 text-slate-900" /></label><button disabled={busy || !product} className="rounded bg-emerald-700 px-3 py-2 text-sm text-white disabled:opacity-50">{busy ? 'Sending…' : 'Send refund request'}</button>{message && <p role="status" className="text-sm">{message}</p>}</form>;
}

export function RefundRequests() {
  const { authToken, dataSourceMode } = useWorkspace(); const [rows, setRows] = useState<RequestRow[]>([]); const [error, setError] = useState(''); const [page, setPage] = useState(1); const [total, setTotal] = useState(0);
  const load = useCallback(async () => { if (!authToken || dataSourceMode !== 'live') return; try { const res = await api(authToken, `/api/v1/refund-requests?page=${page}&page_size=20`); setRows(res.data.items); setTotal(res.meta.total); setError(''); } catch (err) { setError(err instanceof Error ? err.message : 'Unable to load requests'); } }, [authToken, dataSourceMode, page]);
  useEffect(() => { void load(); }, [load]);
  async function review(id: string, status: 'reviewed' | 'rejected') { if (!authToken) return; try { await api(authToken, `/api/v1/refund-requests/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ status }) }); await load(); } catch (err) { setError(err instanceof Error ? err.message : 'Unable to review'); } }
  return <section className="rounded-xl border p-5"><h2 className="text-lg font-semibold">Return requests</h2><p className="text-sm text-slate-500">{total} requests. Reviewing does not return money or change inventory. Handle those separately.</p>{error && <p role="alert" className="text-red-700">{error}</p>}{rows.length === 0 ? <p className="mt-3 text-sm">No requests on this page.</p> : <div className="mt-3 space-y-3">{rows.map(row => <div key={row.id} className="rounded border p-3 text-sm"><strong>{row.product_name} · {row.quantity} {row.unit}</strong><p>Sale {row.sale_id} · {row.status}</p><p>{row.reason}</p>{row.status === 'pending' && <div className="mt-2 flex gap-2"><button onClick={() => void review(row.id, 'reviewed')} className="rounded bg-emerald-700 px-3 py-1 text-white">Mark reviewed</button><button onClick={() => void review(row.id, 'rejected')} className="rounded border px-3 py-1">Reject</button></div>}</div>)}</div>}<div className="mt-3 flex gap-3 text-sm"><button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button><span>Page {page}</span><button disabled={page * 20 >= total} onClick={() => setPage(p => p + 1)}>Next</button></div></section>;
}
