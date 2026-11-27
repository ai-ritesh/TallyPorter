import { useEffect, useState, type FormEvent } from 'react';
import { useWorkspace } from '../../context/WorkspaceContext';

export function BusinessProfileSettings() {
  const { business, client, reloadContext, notify, dataSourceMode } = useWorkspace();
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (business) { setName(business.name); setCurrency(business.currency); setTimezone(business.timezone); } }, [business]);
  async function save(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError('');
    try { await client.updateBusinessProfile({ name: name.trim(), currency: currency.trim().toUpperCase(), timezone: timezone.trim() }); await reloadContext(); notify('Business profile saved.', 'success'); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not save business profile.'); }
    finally { setSaving(false); }
  }
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
    <h2 className="text-lg font-semibold">Business profile</h2>
    <p className="mt-1 text-sm text-slate-500">Currency cannot change after business records have been created. Changing timezone affects report date boundaries.</p>
    {dataSourceMode === 'demo' && <p className="text-xs text-amber-700">Preview changes are temporary.</p>}
    <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3">
      <label className="text-sm">Business name<input required maxLength={120} value={name} onChange={e => setName(e.target.value)} className="mt-1 block rounded border p-2 text-slate-900" /></label>
      <label className="text-sm">Currency code<input required pattern="[A-Z]{3}" maxLength={3} value={currency} onChange={e => setCurrency(e.target.value.toUpperCase())} className="mt-1 block w-24 rounded border p-2 text-slate-900" /></label>
      <label className="text-sm">Timezone<input required maxLength={64} value={timezone} onChange={e => setTimezone(e.target.value)} className="mt-1 block rounded border p-2 text-slate-900" /></label>
      <button disabled={saving} className="rounded bg-emerald-700 px-4 py-2 text-sm text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save profile'}</button>
    </form>{error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </section>;
}
