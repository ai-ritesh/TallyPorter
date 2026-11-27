import { AlertTriangle, RefreshCw, Sparkles } from 'lucide-react';
import { TallyporterApiError } from '../../api/client';
import { useWorkspace } from '../../context/WorkspaceContext';

interface ErrorBannerProps {
  error: unknown;
  onRetry?: () => void;
  compact?: boolean;
}

export function ErrorBanner({ error, onRetry, compact = false }: ErrorBannerProps) {
  const {
    dataSourceMode,
    switchDataSourceMode,
    setConnectionDialogOpen,
    backendHealth,
    apiBaseUrl,
  } = useWorkspace();

  const apiError = error instanceof TallyporterApiError ? error : null;
  const rawMessage =
    apiError?.message ||
    (error instanceof Error ? error.message : 'An unexpected error occurred.');
  const code = apiError?.code;
  const details = apiError?.details ?? [];
  const isNetwork = apiError?.isNetworkError ?? false;
  const isUnauthorized = apiError?.status === 401;
  const isNotFound = apiError?.status === 404;
  const backendReachableOn404 = isNotFound && backendHealth?.status === 'ok';

  const heading = isNetwork
    ? 'API server unreachable'
    : isUnauthorized
      ? 'Authentication required'
      : backendReachableOn404
        ? 'Planned endpoint not implemented yet'
        : 'Request failed';

  const message = backendReachableOn404
    ? `${backendHealth.service} (${backendHealth.version}) is online at ${apiBaseUrl}, but this operation returned 404. Use Prism (:4010) or Sample Store Preview until this backend route is implemented.`
    : rawMessage;

  return (
    <div
      role="alert"
      className={`rounded-lg border border-red-200 bg-red-50/70 text-red-950 dark:border-red-900/60 dark:bg-red-950/35 dark:text-red-100 ${
        compact ? 'p-3.5' : 'p-5'
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-red-950 dark:text-red-100">{heading}</p>
              {code ? (
                <span className="text-xs font-mono text-red-700 dark:text-red-300">
                  · {code}
                </span>
              ) : null}
            </div>
            <p className="text-sm text-red-900 dark:text-red-200">{message}</p>

            {details.length > 0 ? (
              <ul className="mt-2 space-y-1 text-xs text-red-800 dark:text-red-200">
                {details.map((d, idx) => (
                  <li key={`${d.field ?? 'field'}-${idx}`}>
                    {d.field ? <span className="font-mono font-medium">{d.field}: </span> : null}
                    {d.issue}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isUnauthorized ? (
            <button
              type="button"
              onClick={() => setConnectionDialogOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-900 hover:bg-red-50 dark:border-red-800 dark:bg-slate-900 dark:text-red-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Configure Bearer Token
            </button>
          ) : null}

          {(isNetwork || isNotFound) && dataSourceMode === 'live' ? (
            <button
              type="button"
              onClick={() => switchDataSourceMode('demo')}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Preview Sample Store
            </button>
          ) : null}

          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
