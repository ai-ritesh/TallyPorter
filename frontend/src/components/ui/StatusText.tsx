import type { StockStatus } from '../../types/api';
import { CheckCircle2, AlertCircle, XCircle } from 'lucide-react';

export function StockStatusText({ status }: { status: StockStatus }) {
  if (status === 'healthy') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Healthy
      </span>
    );
  }
  if (status === 'low') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Low Stock
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400 whitespace-nowrap">
      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      Out of Stock
    </span>
  );
}

export function PaymentMethodLabel({ method }: { method?: string | null }) {
  const normalized = (method || 'other').toLowerCase();
  const labels: Record<string, string> = {
    cash: 'Cash',
    upi: 'UPI',
    card: 'Card',
    credit: 'Credit (Udhar)',
    other: 'Other',
  };
  return (
    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
      {labels[normalized] ?? method ?? 'Other'}
    </span>
  );
}

export function PaymentStatusLabel({ status }: { status?: string | null }) {
  const normalized = (status || 'unverified').toLowerCase();
  const config: Record<string, { label: string; style: string }> = {
    pending: { label: 'Awaiting payment', style: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300' },
    paid: { label: 'Paid', style: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' },
    unpaid: { label: 'Unpaid · credit', style: 'bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300' },
    unverified: { label: 'Unverified', style: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  };
  const item = config[normalized] ?? config.unverified;
  return <span className={`inline-flex rounded-full px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${item.style}`}>{item.label}</span>;
}
