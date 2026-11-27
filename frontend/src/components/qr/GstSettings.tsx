import React, { useEffect, useState } from 'react';
import { useWorkspace } from '../../context/WorkspaceContext';

export function GstSettings() {
  const { business, client, reloadContext, notify, dataSourceMode } = useWorkspace();
  const [gstin, setGstin] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => setGstin(business?.gstin ?? ''), [business?.id, business?.gstin]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = gstin.trim().toUpperCase();
    if (value && !/^[A-Z0-9]{15}$/.test(value)) { setError('Enter a 15-character GST number using letters and digits.'); return; }
    setSaving(true); setError('');
    try { await client.updateBusinessGstin(value || null); await reloadContext(); notify('GST number saved.', 'success'); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not save GST number.'); }
    finally { setSaving(false); }
  };
  return <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
    <h2 className="text-lg font-semibold">Shop GST number</h2>
    <p className="mt-1 text-sm text-slate-500">Your GST number appears on new sales receipts. Leave blank if not registered.</p>
    {dataSourceMode === 'demo' && <p className="mt-1 text-xs text-amber-700">Preview changes are temporary.</p>}
    <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-2">
      <label className="text-sm font-medium">GSTIN<input value={gstin} onChange={e => setGstin(e.target.value.toUpperCase())} maxLength={15} className="mt-1 block w-64 rounded-md border border-slate-300 bg-white p-2 text-slate-900" placeholder="15-character GSTIN" /></label>
      <button disabled={saving} className="rounded-md bg-emerald-700 px-4 py-2 text-sm text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save GST number'}</button>
    </form>{error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </section>;
}
