import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock3, Users } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';

type Staff = { id: string; name: string; email: string; is_active: boolean };
function StaffEditor({ person, save, cancel }: { person: Staff; save: (person: Staff) => Promise<void>; cancel: () => void }) {
  const [name, setName] = useState(person.name); const [email, setEmail] = useState(person.email); const [active, setActive] = useState(person.is_active); const [saving, setSaving] = useState(false);
  return <form onSubmit={async e => { e.preventDefault(); setSaving(true); try { await save({ ...person, name, email, is_active: active }); } finally { setSaving(false); } }} className="w-full space-y-2">
    <label className="block text-xs">Name<input required maxLength={120} value={name} onChange={e => setName(e.target.value)} className="mt-1 block w-full rounded border p-2 text-sm text-slate-900" /></label>
    <label className="block text-xs">Email<input required type="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} className="mt-1 block w-full rounded border p-2 text-sm text-slate-900" /></label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Account active</label>
    <div className="flex gap-2"><button disabled={saving} className="rounded bg-emerald-700 px-3 py-2 text-xs text-white">Save changes</button><button type="button" onClick={cancel} className="rounded border px-3 py-2 text-xs">Cancel</button></div>
  </form>;
}
export function SalesStaffSettings() {
  const { dataSourceMode, apiBaseUrl, authToken, business } = useWorkspace();
  const [staff, setStaff] = useState<Staff[]>([]);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await fetch(`${apiBaseUrl}/api/v1/auth/sales-staff`, { headers: { Authorization: `Bearer ${authToken}` } });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message ?? 'Unable to load staff.');
    setStaff(json.data.items);
  }, [apiBaseUrl, authToken]);
  useEffect(() => { if (dataSourceMode === 'live' && authToken) void load().catch(e => setMessage(e.message)); }, [dataSourceMode, authToken, load]);
  const approve = async (id: string) => {
    setPending(id); setMessage('');
    try {
      const res = await fetch(`${apiBaseUrl}/api/v1/auth/sales-staff/${encodeURIComponent(id)}/approval`, { method: 'PUT', headers: { Authorization: `Bearer ${authToken}` } });
      const json = await res.json(); if (!res.ok) throw new Error(json.error?.message ?? 'Approval failed.');
      await load(); setMessage('Sales account approved.');
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Approval failed.'); }
    finally { setPending(null); }
  };
  const saveStaff = async (person: Staff) => {
    setMessage('');
    try {
      const response = await fetch(`${apiBaseUrl}/api/v1/auth/sales-staff/${encodeURIComponent(person.id)}`, { method: 'PUT', headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({name: person.name, email: person.email, is_active: person.is_active}) });
      const json = await response.json(); if (!response.ok) throw new Error(json.error?.message ?? 'Could not update account.');
      await load(); setEditing(null); setMessage('Salesperson account updated.');
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Could not update account.'); }
  };
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
    <div className="flex items-center gap-3"><span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700"><Users size={20}/></span><div><h2 className="text-lg font-semibold">Salesperson approvals</h2><p className="text-sm text-slate-500">Review access requests from your sales team.</p></div></div>
    {dataSourceMode === 'demo' ? <p className="mt-4 text-sm">Switch to Live API to manage real accounts.</p> : <>
      <div className="mt-4 rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><p className="text-xs text-slate-500">Owner code · share only with your sales team</p><p className="mt-1 break-all font-mono text-sm font-semibold">{business?.id ?? 'Unavailable'}</p><p className="mt-1 text-xs text-slate-500">Requests using this code appear in this business’s approval list.</p></div>
      {message && <p role="status" className="mt-3 text-sm">{message}</p>}
      <div className="mt-4 space-y-2">{staff.length ? staff.map(person => <div key={person.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3 dark:border-slate-800">{editing === person.id ? <StaffEditor person={person} save={saveStaff} cancel={() => setEditing(null)} /> : <><div><p className="font-semibold">{person.name}</p><p className="text-sm text-slate-500">{person.email}</p></div><div className="flex items-center gap-2">{person.is_active ? <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 size={15}/> Active</span> : <button type="button" disabled={pending === person.id} onClick={() => void approve(person.id)} className="flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><Clock3 size={14}/> Approve / activate</button>}<button type="button" onClick={() => setEditing(person.id)} className="rounded-lg border px-3 py-2 text-xs">Edit</button></div></>}</div>) : <p className="text-sm text-slate-500">No salespeople have requested access yet.</p>}</div>
    </>}
  </section>;
}
