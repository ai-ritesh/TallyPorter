import { useState, type FormEvent } from 'react';
import { ArrowLeft, Boxes, LogIn, ShieldCheck, Sparkles, Store } from 'lucide-react';
import { getApiBaseUrl } from '../../api/client';
import { useWorkspace } from '../../context/WorkspaceContext';

export function AuthScreen() {
  const { setAuthToken, reloadContext, switchDataSourceMode } = useWorkspace();
  const [admin, setAdmin] = useState(false);
  const [register, setRegister] = useState(false);
  const [ownerRegister, setOwnerRegister] = useState(false);
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessCode, setBusinessCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const endpoint = register ? 'sales-register' : ownerRegister ? 'register' : 'login';
      const response = await fetch(`${getApiBaseUrl()}/api/v1/auth/${endpoint}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(register ? { name, business_code: businessCode, email, password } : ownerRegister ? { name, email, password, business_name: businessName, currency: 'INR', timezone: 'Asia/Kolkata' } : { email, password, role: admin ? 'admin' : 'sales' }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.message || 'Unable to continue.');
      if (register) { setRegister(false); setPassword(''); setMessage('Request sent to the business owner. They must approve your account before you can sign in.'); }
      else if (ownerRegister) { setOwnerRegister(false); setPassword(''); setMessage('Admin account created. Sign in to continue.'); }
      else { if (typeof result.data?.access_token !== 'string') throw new Error('Unable to sign in.'); setAuthToken(result.data.access_token); await reloadContext(); }
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to connect to the API.'); }
    finally { setBusy(false); }
  }
  const input = 'mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100';
  return <main className="auth-background min-h-screen px-4 py-10 sm:py-16"><div className="mx-auto grid max-w-5xl overflow-hidden rounded-3xl bg-white shadow-2xl lg:grid-cols-2">
    <div className="auth-intro hidden p-10 text-white lg:flex lg:flex-col lg:justify-between">
      <div><div className="flex items-center gap-3 text-xl font-bold"><span className="rounded-xl bg-white/15 p-2"><Boxes size={24}/></span>Tallyporter</div><p className="mt-16 text-xs font-bold uppercase tracking-[.22em] text-emerald-200">Your store, in focus</p><h1 className="mt-4 text-4xl font-bold leading-tight">A smarter counter.<br/>A clearer day.</h1><p className="mt-5 max-w-sm text-sm leading-7 text-emerald-100">Bring your sales, products and stock together in one calm workspace.</p></div>
      <div className="grid grid-cols-2 gap-3 text-sm"><div className="rounded-2xl border border-white/15 bg-white/10 p-4"><Store className="mb-3 text-emerald-200"/><strong>Stay organized</strong><p className="mt-1 text-xs text-emerald-100">Everything your store needs</p></div><div className="rounded-2xl border border-white/15 bg-white/10 p-4"><ShieldCheck className="mb-3 text-emerald-200"/><strong>Access with care</strong><p className="mt-1 text-xs text-emerald-100">Admin-approved sales accounts</p></div></div>
    </div>
    <section className="p-7 sm:p-10"><div className="mb-8 flex items-center gap-2 font-bold text-emerald-800 lg:hidden"><Boxes/> Tallyporter</div>
      {(admin || ownerRegister) && <button type="button" onClick={() => { setAdmin(false); setOwnerRegister(false); setRegister(false); setError(''); }} className="mb-5 flex items-center gap-1 text-sm text-slate-500"><ArrowLeft size={16}/> Back to sign in</button>}
      <p className="text-xs font-bold uppercase tracking-[.18em] text-emerald-700">{admin ? 'Management access' : 'Your sales workspace'}</p>
      <h2 className="mt-2 text-3xl font-bold text-slate-900">{register ? 'Request sales access' : ownerRegister ? 'Create admin account' : admin ? 'Admin login' : 'Welcome back'}</h2>
      <p className="mt-2 text-sm text-slate-500">{register ? 'Enter the owner code shared by your business.' : ownerRegister ? 'Create your business and owner account.' : admin ? 'Sign in to manage your store and approve your team.' : 'Sign in to start your sales day.'}</p>
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
      <form onSubmit={submit} className="mt-6 space-y-4">
        {(register || ownerRegister) && <label className="block text-sm font-medium text-slate-700">Your name<input className={input} value={name} onChange={e=>setName(e.target.value)} required maxLength={120} autoComplete="name" /></label>}
        {ownerRegister && <label className="block text-sm font-medium">Business name<input className={input} value={businessName} onChange={e=>setBusinessName(e.target.value)} required maxLength={120} /></label>}
        {register && <label className="block text-sm font-medium text-slate-700">Owner code<input className={input} value={businessCode} onChange={e=>setBusinessCode(e.target.value)} required maxLength={128} /></label>}
        <label className="block text-sm font-medium text-slate-700">Email address<input className={input} type="email" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254} autoComplete="email" /></label>
        <label className="block text-sm font-medium text-slate-700">Password<input className={input} type="password" value={password} onChange={e=>setPassword(e.target.value)} required minLength={register || ownerRegister ? 12 : 1} maxLength={256} autoComplete={register || ownerRegister ? 'new-password' : 'current-password'} />{(register || ownerRegister) && <span className="mt-1 block text-xs text-slate-500">At least 12 characters.</span>}</label>
        <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 p-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"><LogIn size={17}/>{busy ? 'Please wait…' : register ? 'Send approval request' : ownerRegister ? 'Create admin account' : 'Sign in'}</button>
      </form>
      {!admin && !ownerRegister && <button type="button" onClick={() => { setRegister(!register); setError(''); setMessage(''); }} className="mt-5 block text-sm font-semibold text-emerald-700 hover:underline">{register ? 'Already have an account? Sign in' : 'New salesperson? Request an account'}</button>}
      {!register && !admin && !ownerRegister && <button type="button" onClick={() => { setOwnerRegister(true); setError(''); setMessage(''); }} className="mt-4 block text-sm font-semibold text-slate-600 hover:text-emerald-700">Create an admin account</button>}
      <button type="button" onClick={() => switchDataSourceMode('demo')} className="mt-4 flex items-center gap-1.5 text-sm text-slate-500 hover:text-emerald-700"><Sparkles size={15}/> Explore sample store</button>
      {!register && !admin && !ownerRegister && <button type="button" onClick={() => { setAdmin(true); setError(''); setMessage(''); }} className="mt-4 flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-emerald-700"><ShieldCheck size={15}/> Admin login</button>}
    </section>
  </div></main>;
}
