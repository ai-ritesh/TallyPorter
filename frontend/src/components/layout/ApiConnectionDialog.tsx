import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, LogOut, RefreshCw, Server, XCircle } from 'lucide-react';
import { TallyporterApiError } from '../../api/client';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { HealthData } from '../../types/api';
import { SlideOver } from '../ui/SlideOver';

export function ApiConnectionDialog() {
  const {
    connectionDialogOpen,
    setConnectionDialogOpen,
    apiBaseUrl,
    dataSourceMode,
    switchDataSourceMode,
    authToken,
    setAuthToken,
    clearSession,
    client,
    reloadContext,
    triggerRefresh,
  } = useWorkspace();

  const [draftToken, setDraftToken] = useState(authToken);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthResult, setHealthResult] = useState<HealthData | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const handleCheckHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthResult(null);
    setHealthError(null);
    try {
      const res = await client.getHealth();
      setHealthResult(res);
    } catch (err) {
      const msg =
        err instanceof TallyporterApiError
          ? err.message
          : 'Failed to reach health endpoint.';
      setHealthError(msg);
    } finally {
      setHealthLoading(false);
    }
  }, [client]);

  useEffect(() => {
    if (connectionDialogOpen) {
      setDraftToken(authToken);
      void handleCheckHealth();
    }
  }, [connectionDialogOpen, authToken, handleCheckHealth]);

  const handleSaveToken = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthToken(draftToken);
    void reloadContext();
    triggerRefresh();
    setConnectionDialogOpen(false);
  };

  return (
    <SlideOver
      open={connectionDialogOpen}
      onClose={() => setConnectionDialogOpen(false)}
      title="API Connection & Data Mode"
      subtitle="Configured via VITE_API_BASE_URL for Prism (:4010) or FastAPI (:8000)."
    >
      <div className="space-y-6">
        {/* Data Source Mode Switch */}
        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Data Source
          </h3>
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => switchDataSourceMode('live')}
              className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                dataSourceMode === 'live'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
              }`}
            >
              Live API Server
            </button>
            <button
              type="button"
              onClick={() => switchDataSourceMode('demo')}
              className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                dataSourceMode === 'demo'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
              }`}
            >
              Sample Store Preview
            </button>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {dataSourceMode === 'live'
              ? 'All requests route directly to the configured OpenAPI backend. Ensure CORS_ORIGINS includes this frontend origin.'
              : 'Uses isolated frontend sample data for UI preview. Records created in this mode are not persisted to the backend.'}
          </p>
        </section>

        {/* Endpoint & Health Check */}
        <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              API Endpoint
            </h3>
            <button
              type="button"
              onClick={() => void handleCheckHealth()}
              disabled={healthLoading}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw
                className={`h-3 w-3 ${healthLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Test /api/v1/health
            </button>
          </div>

          <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Server className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span className="truncate">{apiBaseUrl}</span>
          </div>

          {healthResult ? (
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <span>
                {healthResult.service} v{healthResult.version} · status: {healthResult.status}
              </span>
            </div>
          ) : null}

          {healthError ? (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400" aria-hidden="true" />
              <span>{healthError}</span>
            </div>
          ) : null}
        </section>

        {/* Development-only bearer token configuration. Never expose this control in production builds. */}
        {import.meta.env.DEV ? <form onSubmit={handleSaveToken} className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <KeyRound className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Development Bearer Token (Session Only)
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Sent as <code className="font-mono text-slate-800 dark:text-slate-200">Authorization: Bearer ...</code> for
            FastAPI endpoints requiring an enabled dev token. Stored only in browser sessionStorage.
          </p>
          <textarea
            rows={3}
            value={draftToken}
            onChange={(e) => setDraftToken(e.target.value)}
            placeholder="Optional development bearer token..."
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setDraftToken('');
                clearSession();
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out & Clear Context
            </button>
            <button
              type="submit"
              className="rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
            >
              Save & Reconnect
            </button>
          </div>
        </form> : null}
      </div>
    </SlideOver>
  );
}
