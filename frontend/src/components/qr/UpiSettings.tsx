import { useEffect, useState, type FormEvent } from 'react';
import { useWorkspace } from '../../context/WorkspaceContext';

export function UpiSettings() {
  const { business, client, reloadContext, notify, dataSourceMode } = useWorkspace();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => setValue(business?.upi_id ?? ''), [business?.id, business?.upi_id]);
  async function save(e: FormEvent) {
    e.preventDefault(); const upi = value.trim();
    if (upi && !/^[A-Za-z0-9._-]{2,}@[A-Za-z0-9._-]{2,}$/.test(upi)) { setError('Enter a valid UPI ID, such as name@bank.'); return; }
    setSaving(true); setError('');
    try {
      const expected = upi || null;
      const saved = await client.updateBusinessUpi(expected);
      if (saved !== expected) throw new Error('The server did not confirm the saved UPI ID. Please retry.');
      const verified = await client.getCurrentUser();
      if ((verified.business.upi_id ?? null) !== expected) throw new Error('The UPI ID did not persist in the shop record. Please retry.');
      await reloadContext();
      setValue(verified.business.upi_id ?? '');
      notify('UPI ID saved to this shop and ready for new bills.', 'success');
    }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not save UPI ID.'); }
    finally { setSaving(false); }
  }
  if (dataSourceMode !== 'live') return null;
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"><h2 className="font-semibold">UPI payments</h2><p className="mt-1 text-sm text-slate-500">This address receives payments from new bill QR codes. Confirm the recipient in your UPI app.</p><form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-2"><label className="text-sm">UPI ID<input value={value} onChange={e => setValue(e.target.value)} maxLength={128} className="mt-1 block w-64 rounded border p-2 text-slate-900" placeholder="name@bank" /></label><button disabled={saving} className="rounded bg-emerald-700 px-4 py-2 text-sm text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save UPI ID'}</button></form>{error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}</section>;
}
