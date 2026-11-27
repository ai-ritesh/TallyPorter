import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { getApiBaseUrl } from '../../api/client';
import { useWorkspace } from '../../context/WorkspaceContext';
import { formatCurrency, getTodayDateInputValue } from '../../utils/decimal';

interface Expense {
  id: string;
  category: string;
  description: string;
  amount: string;
  expense_date: string;
}

export function ExpensePanel() {
  const { authToken, dataSourceMode, business } = useWorkspace();
  const [items, setItems] = useState<Expense[]>([]);
  const [total, setTotal] = useState('0.00');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(getTodayDateInputValue);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const retry = useRef<{ payload: string; key: string } | null>(null);

  const load = useCallback(async () => {
    if (!authToken || dataSourceMode !== 'live') return;
    try {
      const response = await fetch(`${getApiBaseUrl()}/api/v1/expenses?page_size=100`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const body = await response.json();
      if (!response.ok || !body.success) throw new Error(body.error?.message || 'Unable to load expenses');
      setItems(body.data.items);
      setTotal(body.data.total_amount);
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to load expenses');
    }
  }, [authToken, dataSourceMode]);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const payload = JSON.stringify({ category, description, amount, expense_date: date });
    if (!retry.current || retry.current.payload !== payload) {
      retry.current = { payload, key: crypto.randomUUID() };
    }
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`${getApiBaseUrl()}/api/v1/expenses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'Idempotency-Key': retry.current.key,
        },
        body: payload,
      });
      const body = await response.json();
      if (!response.ok || !body.success) throw new Error(body.error?.message || 'Unable to save expense');
      retry.current = null;
      setCategory('');
      setDescription('');
      setAmount('');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to save expense');
    } finally {
      setBusy(false);
    }
  }

  const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Operating expenses</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Record and review business expenses.</p>
      {dataSourceMode !== 'live' ? (
        <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">Connect to your account to record expenses.</p>
      ) : (
        <>
          {message && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{message}</p>}
          <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm font-medium">Category<input className={input} required maxLength={80} value={category} onChange={e => setCategory(e.target.value)} /></label>
            <label className="text-sm font-medium">Description<input className={input} required maxLength={500} value={description} onChange={e => setDescription(e.target.value)} /></label>
            <label className="text-sm font-medium">Amount<input className={input} required inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value={amount} onChange={e => setAmount(e.target.value)} /></label>
            <label className="text-sm font-medium">Date<input className={input} required type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
            <button disabled={busy || !authToken} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Add expense'}</button>
          </form>
          <p className="mt-5 text-sm font-semibold">Total expenses · {formatCurrency(total, business?.currency ?? 'INR')}</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b border-slate-200 dark:border-slate-700"><th className="py-2">Date</th><th>Category</th><th>Description</th><th className="text-right">Amount</th></tr></thead>
              <tbody>{items.map(item => <tr key={item.id} className="border-b border-slate-100 dark:border-slate-800"><td className="py-3">{item.expense_date}</td><td>{item.category}</td><td>{item.description}</td><td className="text-right">{formatCurrency(item.amount, business?.currency ?? 'INR')}</td></tr>)}</tbody>
            </table>
            {items.length === 0 && <p className="py-4 text-sm text-slate-500">No expenses recorded.</p>}
          </div>
        </>
      )}
    </section>
  );
}
