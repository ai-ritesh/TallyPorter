import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  HelpCircle,
  History,
  Send,
  ShieldCheck,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { TallyporterApiError } from '../../api/client';
import { useWorkspace, type PageRoute } from '../../context/WorkspaceContext';
import type {
  AssistantConfirmData,
  AssistantParseData,
  Product,
  Supplier,
} from '../../types/api';
import { formatCurrency, formatDateTimeIST, formatQuantity } from '../../utils/decimal';
import { createIdempotencyKey } from '../../utils/idempotency';
import { parseLocalCommand, type LocalParseResult } from '../../utils/localCommandParser';
import { ErrorBanner } from '../ui/ErrorBanner';
import { SlideOver } from '../ui/SlideOver';

const EXAMPLE_COMMANDS = [
  'Bought rice from Rahul at 48rs/kg for 10kg',
  'Sold 5 kg rice via UPI',
  'Adjust tata salt by -2 damaged pack',
];

const INTENT_LABELS: Record<AssistantParseData['intent'], string> = {
  create_purchase: 'Record Purchase',
  create_sale: 'Record Sale',
  inventory_adjustment: 'Inventory Adjustment',
  unknown: 'Unrecognized Action',
};

const RESOURCE_ROUTES: Record<AssistantConfirmData['resource_type'], PageRoute> = {
  purchase: 'purchases',
  sale: 'sales',
  inventory_adjustment: 'inventory',
};

interface SessionTurn {
  id: string;
  command: string;
  outcome: string;
  timestamp: string;
}

export function AssistantDrawer() {
  const {
    assistantOpen,
    closeAssistant,
    assistantPrefill,
    clearAssistantPrefill,
    client,
    dataSourceMode,
    user,
    business,
    isOnline,
    queueOfflineDraft,
    triggerRefresh,
    navigate,
    notify,
  } = useWorkspace();

  const [message, setMessage] = useState('');
  const [conversationId] = useState(() => `conv_${Date.now().toString(36)}`);
  const [parsing, setParsing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [parseResult, setParseResult] = useState<AssistantParseData | null>(null);
  const [localResult, setLocalResult] = useState<LocalParseResult | null>(null);
  const [confirmResult, setConfirmResult] = useState<AssistantConfirmData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [history, setHistory] = useState<SessionTurn[]>([]);

  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const confirmIdempotencyRef = useRef<string | null>(null);
  const localTimestampRef = useRef<string | null>(null);

  useEffect(() => {
    if (assistantPrefill) {
      setMessage(assistantPrefill);
      clearAssistantPrefill();
    }
  }, [assistantPrefill, clearAssistantPrefill]);

  useEffect(() => {
    if (!assistantOpen) return;
    let cancelled = false;
    Promise.all([
      client.listProducts({ page: 1, page_size: 100 }).catch(() => null),
      client.listSuppliers({ page: 1, page_size: 100 }).catch(() => null),
    ]).then(([prodRes, supRes]) => {
      if (cancelled) return;
      if (prodRes) setProducts(prodRes.items);
      if (supRes) setSuppliers(supRes.items);
    });
    return () => {
      cancelled = true;
    };
  }, [assistantOpen, client]);

  const productsMap = Object.fromEntries(products.map((p) => [p.id, p]));
  const suppliersMap = Object.fromEntries(suppliers.map((s) => [s.id, s]));

  const handleReset = () => {
    setParseResult(null);
    setLocalResult(null);
    setConfirmResult(null);
    setError(null);
    confirmIdempotencyRef.current = null;
  };

  const handleParse = async (e?: React.FormEvent, overrideMessage?: string) => {
    if (e) e.preventDefault();
    const text = (overrideMessage ?? message).trim();
    if (!text) return;

    setParsing(true);
    setError(null);
    setConfirmResult(null);
    setLocalResult(null);
    confirmIdempotencyRef.current = null;

    if (!isOnline || dataSourceMode === "live") {
      localTimestampRef.current = new Date().toISOString();
      const parsed = parseLocalCommand(text, products, suppliers);
      setParseResult(null);
      setLocalResult(parsed);
      setParsing(false);
      return;
    }

    try {
      const result = await client.parseAssistantCommand({
        message: text,
        conversation_id: conversationId,
        locale: 'en-IN',
      });
      setParseResult(result);
    } catch (err) {
      setError(err);
    } finally {
      setParsing(false);
    }
  };

  const handleSaveOfflineDraft = () => {
    if (!localResult || localResult.status !== 'ready_for_review' || !localResult.product || !localResult.quantity) {
      return;
    }
    const bizId = business?.id ?? 'default';
    if (localResult.intent === 'create_purchase' && localResult.supplier && localResult.unitPriceOrCost) {
      queueOfflineDraft({
        businessId: bizId,
        type: 'purchase',
        summary: localResult.summary,
        purchasePayload: {
          supplier_id: localResult.supplier.id,
          purchased_at: new Date().toISOString(),
          items: [
            {
              product_id: localResult.product.id,
              quantity: localResult.quantity,
              unit: localResult.product.unit,
              unit_cost: localResult.unitPriceOrCost,
            },
          ],
          note: 'Drafted offline via rule parser',
        },
      });
    } else if (localResult.intent === 'create_sale' && localResult.unitPriceOrCost) {
      queueOfflineDraft({
        businessId: bizId,
        type: 'sale',
        summary: localResult.summary,
        salePayload: {
          sold_at: new Date().toISOString(),
          payment_method: localResult.paymentMethod,
          items: [
            {
              product_id: localResult.product.id,
              quantity: localResult.quantity,
              unit: localResult.product.unit,
              unit_price: localResult.unitPriceOrCost,
            },
          ],
          note: 'Drafted offline via rule parser',
        },
      });
    } else if (localResult.intent === 'inventory_adjustment') {
      queueOfflineDraft({
        businessId: bizId,
        type: 'inventory_adjustment',
        summary: localResult.summary,
        adjustmentPayload: {
          product_id: localResult.product.id,
          quantity_delta: localResult.quantity,
          reason: localResult.reason ?? 'Offline stock adjustment',
        },
      });
    }
    setHistory((prev) => [
      {
        id: `turn_${Date.now()}`,
        command: message.trim(),
        outcome: `Saved offline draft: ${localResult.summary}`,
        timestamp: new Date().toISOString(),
      },
      ...prev,
    ]);
    setLocalResult(null);
    setMessage('');
  };

  const handleConfirmLocal = async () => {
    if (!localResult || localResult.status !== 'ready_for_review' || !localResult.product || !localResult.quantity) return;
    if (user?.role === 'owner' && localResult.intent === 'create_sale') { setError(new Error('Sales are recorded from a sales account.')); return; }
    if (!confirmIdempotencyRef.current) confirmIdempotencyRef.current = createIdempotencyKey();
    setConfirming(true); setError(null);
    try {
      const product = localResult.product;
      const key = confirmIdempotencyRef.current;
      if (localResult.intent === 'create_purchase' && localResult.supplier && localResult.unitPriceOrCost) {
        await client.createPurchase({ supplier_id: localResult.supplier.id, purchased_at: localTimestampRef.current ?? new Date().toISOString(), items: [{ product_id: product.id, quantity: localResult.quantity, unit: product.unit, unit_cost: localResult.unitPriceOrCost }], note: 'Reviewed assistant entry' }, key);
      } else if (localResult.intent === 'inventory_adjustment') {
        await client.createInventoryAdjustment({ product_id: product.id, quantity_delta: localResult.quantity, reason: localResult.reason ?? 'Reviewed assistant entry' }, key);
      } else if (localResult.intent === 'create_sale' && localResult.unitPriceOrCost) {
        await client.createSale({ sold_at: localTimestampRef.current ?? new Date().toISOString(), payment_method: localResult.paymentMethod, items: [{ product_id: product.id, quantity: localResult.quantity, unit: product.unit, unit_price: localResult.unitPriceOrCost }], note: 'Reviewed assistant entry' }, key);
      } else throw new Error('This request is incomplete.');
      confirmIdempotencyRef.current = null; setLocalResult(null); setMessage(''); triggerRefresh(); notify('Entry recorded.', 'success');
    } catch (err) { setError(err); }
    finally { setConfirming(false); }
  };

  const handleConfirm = async () => {
    if (!parseResult?.confirmation_token) return;
    if (!confirmIdempotencyRef.current) {
      confirmIdempotencyRef.current = createIdempotencyKey();
    }
    setConfirming(true);
    setError(null);

    const submittedCommand = message.trim();

    try {
      const executed = await client.confirmAssistantAction(
        { confirmation_token: parseResult.confirmation_token },
        confirmIdempotencyRef.current,
      );
      setConfirmResult(executed);
      setHistory((prev) => [
        {
          id: executed.action_id,
          command: submittedCommand,
          outcome: executed.message,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ]);
      setParseResult(null);
      setMessage('');
      confirmIdempotencyRef.current = null;
      triggerRefresh();
      notify(executed.message, 'success');
    } catch (err) {
      if (err instanceof TallyporterApiError && (err.status === 409 || err.status === 422)) {
        confirmIdempotencyRef.current = null;
      }
      setError(err);
    } finally {
      setConfirming(false);
    }
  };

  const currency = business?.currency ?? 'INR';
  const timezone = business?.timezone ?? 'Asia/Kolkata';

  return (
    <SlideOver
      open={assistantOpen}
      onClose={closeAssistant}
      title="Tallyporter Assistant"
      subtitle="Natural-language entry with mandatory review before any data changes."
      widthClass="max-w-xl"
    >
      <div className="space-y-5">
        {/* Safety Boundary Note */}
        <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <p>
            Commands are parsed read-only first. Stock and ledger records update only after you
            review and click <span className="font-semibold text-slate-800 dark:text-slate-100">Confirm & Record</span>.
            Business-data Q&A and cross-record analytics remain pending backend RAG contracts.
          </p>
        </div>

        {!isOnline ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
            <p>
              Offline mode active: using the local deterministic parser to validate and save drafts
              for manual review once connectivity returns.
            </p>
          </div>
        ) : null}

        {/* Command Input Form */}
        <form onSubmit={handleParse} className="space-y-3">
          <label htmlFor="assistant-command" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
            Describe a purchase, sale, or stock correction
          </label>
          <textarea
            id="assistant-command"
            rows={3}
            maxLength={2000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder='e.g. "Bought rice from Rahul at 48rs/kg for 10kg"'
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums-ledger">
              {message.length}/2000
            </span>
            <button
              type="submit"
              disabled={parsing || !message.trim()}
              className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {parsing ? 'Parsing...' : isOnline ? 'Parse Command' : 'Parse Offline'}
            </button>
          </div>
        </form>

        {/* Quick Examples */}
        {!parseResult && !confirmResult && !localResult ? (
          <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Try an example command
            </p>
            <div className="flex flex-col gap-1.5">
              {EXAMPLE_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => {
                    setMessage(cmd);
                    void handleParse(undefined, cmd);
                  }}
                  className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <span className="truncate">{cmd}</span>
                  <ArrowRight className="ml-2 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {error ? <ErrorBanner error={error} compact /> : null}

        {/* Offline Local Parse Result */}
        {localResult ? (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Review suggested entry · {INTENT_LABELS[localResult.intent]}
              </p>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
              >
                Clear
              </button>
            </div>
            <p className="text-sm text-slate-900 dark:text-slate-100">{localResult.summary}</p>
            {localResult.status === 'needs_clarification' ? (
              <p className="text-xs text-amber-800 dark:text-amber-300">
                {localResult.clarificationQuestion}
              </p>
            ) : (
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {isOnline && dataSourceMode === 'live' ? <button type="button" disabled={confirming} onClick={() => void handleConfirmLocal()} className="rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50">{confirming ? 'Recording…' : 'Confirm & record'}</button> : <button
                  type="button"
                  onClick={handleSaveOfflineDraft}
                  className="rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
                >
                  Save as Offline Draft
                </button>}
              </div>
            )}
          </div>
        ) : null}

        {/* Clarification State */}
        {parseResult && parseResult.status === 'needs_clarification' ? (
          <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/35">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                <HelpCircle className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                <span className="text-xs font-semibold">
                  Clarification Needed · {INTENT_LABELS[parseResult.intent]}
                </span>
              </div>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100 cursor-pointer"
              >
                Clear
              </button>
            </div>
            <p className="text-sm text-slate-900 dark:text-slate-100">
              {parseResult.clarification_question || parseResult.summary}
            </p>
            {parseResult.missing_fields.length > 0 ? (
              <p className="text-xs text-amber-900 dark:text-amber-200">
                Missing fields:{' '}
                <span className="font-mono font-medium">
                  {parseResult.missing_fields.join(', ')}
                </span>
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Confirmation-Gated Proposal State */}
        {parseResult && parseResult.status === 'needs_confirmation' ? (
          <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Proposed Action · {INTENT_LABELS[parseResult.intent]}
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                  {parseResult.summary}
                </p>
              </div>
              <button
                type="button"
                onClick={handleReset}
                aria-label="Discard proposal"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {parseResult.proposal ? (
              <div className="space-y-3">
                {parseResult.proposal.supplier_id ? (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Supplier</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {suppliersMap[parseResult.proposal.supplier_id]?.name ??
                        parseResult.proposal.supplier_id}
                    </span>
                  </div>
                ) : null}

                {parseResult.proposal.items && parseResult.proposal.items.length > 0 ? (
                  <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-700">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2 font-medium">Item</th>
                          <th className="px-3 py-2 text-right font-medium">Qty</th>
                          <th className="px-3 py-2 text-right font-medium">Rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {parseResult.proposal.items.map((item, idx) => (
                          <tr key={`${item.product_id}-${idx}`}>
                            <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                              {productsMap[item.product_id]?.name ?? item.product_id}
                            </td>
                            <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                              {formatQuantity(item.quantity)} {item.unit}
                            </td>
                            <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300 tabular-nums-ledger">
                              {formatCurrency(item.unit_cost, currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}

                {parseResult.proposal.total ? (
                  <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-sm dark:border-slate-800">
                    <span className="font-medium text-slate-600 dark:text-slate-300">
                      Estimated Total
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums-ledger">
                      {formatCurrency(parseResult.proposal.total, currency)}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}

            {parseResult.expires_at ? (
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Confirmation expires at {formatDateTimeIST(parseResult.expires_at, timezone)}
                </span>
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={handleReset}
                disabled={confirming}
                className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={() => void handleConfirm()}
                disabled={confirming || !parseResult.confirmation_token}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {confirming ? 'Recording...' : 'Confirm & Record'}
              </button>
            </div>
          </div>
        ) : null}

        {/* Executed Confirmation Receipt */}
        {confirmResult ? (
          <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/35">
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">
                  Action Recorded
                </p>
                <p className="text-sm text-emerald-900 dark:text-emerald-200">
                  {confirmResult.message}
                </p>
                <p className="text-xs font-mono text-emerald-800 dark:text-emerald-300">
                  {confirmResult.resource_type} · {confirmResult.resource_id}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleReset}
                className="rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-900 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200 cursor-pointer"
              >
                New Command
              </button>
              <button
                type="button"
                onClick={() => {
                  navigate(RESOURCE_ROUTES[confirmResult.resource_type]);
                  closeAssistant();
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
              >
                Open {RESOURCE_ROUTES[confirmResult.resource_type]}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}

        {/* In-Session Conversation History */}
        {history.length > 0 ? (
          <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Session History (In-Memory)</span>
            </div>
            <ul className="space-y-2">
              {history.map((turn) => (
                <li
                  key={turn.id}
                  className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/50"
                >
                  <p className="font-medium text-slate-900 dark:text-slate-100">“{turn.command}”</p>
                  <p className="mt-0.5 text-slate-600 dark:text-slate-300">{turn.outcome}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </SlideOver>
  );
}
