import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  getApiBaseUrl,
  HttpTallyporterClient,
  TallyporterApiError,
  type TallyporterClient,
} from '../api/client';
import { DemoPreviewClient } from '../api/demoClient';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type { Business, HealthData, User } from '../types/api';
import {
  createOfflineDraft,
  loadOfflineDrafts,
  saveOfflineDrafts,
  type OfflineDraftRecord,
} from '../utils/offlineDrafts';

export type PageRoute =
  | 'dashboard'
  | 'products'
  | 'inventory'
  | 'suppliers'
  | 'purchases'
  | 'sales'
  | 'history'
  | 'reports'
  | 'analytics'
  | 'gst'
  | 'settings';

export type DataSourceMode = 'live' | 'demo';
export type ThemeMode = 'light' | 'dark';

export interface ToastNotice {
  id: string;
  title: string;
  tone: 'success' | 'error' | 'info';
}

interface WorkspaceContextValue {
  route: PageRoute;
  navigate: (route: PageRoute, options?: { lowStockOnly?: boolean }) => void;
  inventoryLowStockFilter: boolean;
  setInventoryLowStockFilter: (value: boolean) => void;
  client: TallyporterClient;
  dataSourceMode: DataSourceMode;
  switchDataSourceMode: (mode: DataSourceMode) => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  isOnline: boolean;
  apiBaseUrl: string;
  authToken: string;
  setAuthToken: (token: string) => void;
  clearSession: () => void;
  user: User | null;
  business: Business | null;
  backendHealth: HealthData | null;
  contextLoading: boolean;
  contextError: TallyporterApiError | null;
  reloadContext: () => Promise<void>;
  refreshVersion: number;
  triggerRefresh: () => void;
  assistantOpen: boolean;
  openAssistant: (prefill?: string) => void;
  closeAssistant: () => void;
  assistantPrefill: string;
  clearAssistantPrefill: () => void;
  connectionDialogOpen: boolean;
  setConnectionDialogOpen: (open: boolean) => void;
  offlineDrafts: OfflineDraftRecord[];
  queueOfflineDraft: (
    draft: Omit<OfflineDraftRecord, 'id' | 'idempotencyKey' | 'createdAt' | 'status'>,
  ) => OfflineDraftRecord;
  syncOfflineDraft: (draftId: string) => Promise<void>;
  removeOfflineDraft: (draftId: string) => void;
  clearSyncedOfflineDrafts: () => void;
  notify: (title: string, tone?: 'success' | 'error' | 'info') => void;
  toasts: ToastNotice[];
  dismissToast: (id: string) => void;
}

const TOKEN_STORAGE_KEY = 'tallyporter_bearer_token';
const MODE_STORAGE_KEY = 'tallyporter_data_mode';
const THEME_STORAGE_KEY = 'tallyporter_theme';

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function readInitialRoute(): PageRoute {
  if (typeof window === 'undefined') return 'dashboard';
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (
    hash === 'products' ||
    hash === 'inventory' ||
    hash === 'suppliers' ||
    hash === 'purchases' ||
    hash === 'sales' ||
    hash === 'history' ||
    hash === 'reports' ||
    hash === 'analytics' ||
    hash === 'gst' ||
    hash === 'settings'
  ) {
    return hash;
  }
  return 'dashboard';
}

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<PageRoute>(readInitialRoute);
  const [inventoryLowStockFilter, setInventoryLowStockFilter] = useState(false);
  const isOnline = useOnlineStatus();

  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const [dataSourceMode, setDataSourceMode] = useState<DataSourceMode>(() => {
    try {
      const saved = sessionStorage.getItem(MODE_STORAGE_KEY);
      return saved === 'demo' ? 'demo' : 'live';
    } catch {
      return 'live';
    }
  });

  const [authToken, setAuthTokenState] = useState<string>(() => {
    try {
      return sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });

  const tokenRef = useRef(authToken);
  tokenRef.current = authToken;

  const liveClient = useMemo(
    () =>
      new HttpTallyporterClient({
        baseUrl: getApiBaseUrl(),
        getToken: () => tokenRef.current || null,
      }),
    [],
  );

  const demoClient = useMemo(() => new DemoPreviewClient(), []);

  const client: TallyporterClient = dataSourceMode === 'demo' ? demoClient : liveClient;

  const [user, setUser] = useState<User | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [backendHealth, setBackendHealth] = useState<HealthData | null>(null);
  const [contextLoading, setContextLoading] = useState<boolean>(true);
  const [contextError, setContextError] = useState<TallyporterApiError | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantPrefill, setAssistantPrefill] = useState('');
  const [connectionDialogOpen, setConnectionDialogOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const [offlineDrafts, setOfflineDrafts] = useState<OfflineDraftRecord[]>(() =>
    loadOfflineDrafts(),
  );

  useEffect(() => {
    saveOfflineDrafts(offlineDrafts);
  }, [offlineDrafts]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (title: string, tone: 'success' | 'error' | 'info' = 'success') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, title, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  const setAuthToken = useCallback((token: string) => {
    setAuthTokenState(token);
    tokenRef.current = token;
    try {
      if (token.trim()) {
        sessionStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
      } else {
        sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    } catch {
      // ignore storage restrictions
    }
  }, []);

  const switchDataSourceMode = useCallback((mode: DataSourceMode) => {
    setDataSourceMode(mode);
    try {
      sessionStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage restrictions
    }
    setUser(null);
    setBusiness(null);
    setRefreshVersion((v) => v + 1);
  }, []);

  const reloadContext = useCallback(async () => {
    setContextLoading(true);
    setContextError(null);
    const [healthResult, userResult] = await Promise.allSettled([
      client.getHealth(),
      client.getCurrentUser(),
    ]);

    if (healthResult.status === 'fulfilled') {
      setBackendHealth(healthResult.value);
    } else {
      setBackendHealth(null);
    }

    if (userResult.status === 'fulfilled') {
      setUser(userResult.value.user);
      setBusiness(userResult.value.business);
    } else {
      const err = userResult.reason;
      const apiErr =
        err instanceof TallyporterApiError
          ? err
          : new TallyporterApiError({
              message: 'Failed to load business context.',
              status: 0,
              code: 'CONTEXT_LOAD_ERROR',
            });
      setContextError(apiErr);
      setUser(null);
      setBusiness(null);
    }
    setContextLoading(false);
  }, [client]);

  const clearSession = useCallback(() => {
    const previousToken = tokenRef.current;
    if (previousToken) {
      void fetch(getApiBaseUrl() + '/api/v1/auth/logout', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + previousToken },
      }).catch(() => notify('Signed out locally. The server session could not be revoked.', 'error'));
    }
    setAuthToken('');
    setUser(null);
    setBusiness(null);
    setContextError(null);
    setRefreshVersion((v) => v + 1);
    notify('Cleared session token and business context.', 'info');
    void reloadContext();
  }, [setAuthToken, notify, reloadContext]);

  useEffect(() => {
    void reloadContext();
  }, [reloadContext, dataSourceMode]);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(readInitialRoute());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback(
    (nextRoute: PageRoute, options?: { lowStockOnly?: boolean }) => {
      if (nextRoute === 'inventory' && options?.lowStockOnly !== undefined) {
        setInventoryLowStockFilter(options.lowStockOnly);
      } else if (nextRoute === 'inventory' && options?.lowStockOnly === undefined) {
        setInventoryLowStockFilter(false);
      }
      setRoute(nextRoute);
      if (typeof window !== 'undefined') {
        const targetHash = nextRoute === 'dashboard' ? '#/' : `#/${nextRoute}`;
        if (window.location.hash !== targetHash) {
          window.location.hash = targetHash;
        }
      }
    },
    [],
  );

  const triggerRefresh = useCallback(() => {
    setRefreshVersion((v) => v + 1);
  }, []);

  const openAssistant = useCallback((prefill?: string) => {
    if (prefill) {
      setAssistantPrefill(prefill);
    }
    setAssistantOpen(true);
  }, []);

  const closeAssistant = useCallback(() => {
    setAssistantOpen(false);
  }, []);

  const clearAssistantPrefill = useCallback(() => {
    setAssistantPrefill('');
  }, []);

  const queueOfflineDraft = useCallback(
    (
      draftInput: Omit<OfflineDraftRecord, 'id' | 'idempotencyKey' | 'createdAt' | 'status'>,
    ) => {
      const record = createOfflineDraft({ ...draftInput, ownerUserId: user?.id });
      setOfflineDrafts((prev) => [record, ...prev]);
      notify('Saved transaction as a local offline draft.', 'info');
      return record;
    },
    [notify, user?.id],
  );

  const syncOfflineDraft = useCallback(
    async (draftId: string) => {
      const target = offlineDrafts.find((d) => d.id === draftId);
      if (!target || target.status === 'synced' || (target.businessId !== business?.id && target.businessId !== 'default') || (target.ownerUserId && target.ownerUserId !== user?.id) || (user?.role === 'cashier' && !target.ownerUserId)) return;

      try {
        let resourceId = '';
        if (target.type === 'purchase' && target.purchasePayload) {
          const res = await client.createPurchase(target.purchasePayload, target.idempotencyKey);
          resourceId = res.id;
        } else if (target.type === 'sale' && target.salePayload) {
          const res = await client.createSale(target.salePayload, target.idempotencyKey);
          resourceId = res.id;
        } else if (target.type === 'inventory_adjustment' && target.adjustmentPayload) {
          const res = await client.createInventoryAdjustment(
            target.adjustmentPayload,
            target.idempotencyKey,
          );
          resourceId = res.id;
        } else {
          throw new Error('Draft payload is incomplete.');
        }

        setOfflineDrafts((prev) =>
          prev.map((d) =>
            d.id === draftId
              ? { ...d, status: 'synced', syncedResourceId: resourceId, lastError: undefined }
              : d,
          ),
        );
        triggerRefresh();
        notify(`Draft submitted to server (${resourceId}).`, 'success');
      } catch (err) {
        const isConflict = err instanceof TallyporterApiError && err.status === 409;
        const msg =
          err instanceof TallyporterApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Submission failed.';
        setOfflineDrafts((prev) =>
          prev.map((d) =>
            d.id === draftId
              ? {
                  ...d,
                  status: isConflict ? 'conflict' : 'failed',
                  lastError: msg,
                }
              : d,
          ),
        );
        notify(msg, 'error');
      }
    },
    [offlineDrafts, client, triggerRefresh, notify, business?.id, user?.id, user?.role],
  );

  const removeOfflineDraft = useCallback((draftId: string) => {
    setOfflineDrafts((prev) => prev.filter((d) => d.id !== draftId));
  }, []);

  const clearSyncedOfflineDrafts = useCallback(() => {
    setOfflineDrafts((prev) => prev.filter((d) => d.status !== 'synced'));
  }, []);

  const visibleDrafts = useMemo(() => {
    const bizId = business?.id;
    if (!bizId) return offlineDrafts;
    return offlineDrafts.filter((d) => (d.businessId === bizId || d.businessId === 'default') && (d.ownerUserId ? d.ownerUserId === user?.id : user?.role !== 'cashier'));
  }, [offlineDrafts, business?.id, user?.id, user?.role]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      route,
      navigate,
      inventoryLowStockFilter,
      setInventoryLowStockFilter,
      client,
      dataSourceMode,
      switchDataSourceMode,
      theme,
      toggleTheme,
      isOnline,
      apiBaseUrl: getApiBaseUrl(),
      authToken,
      setAuthToken,
      clearSession,
      user,
      business,
      backendHealth,
      contextLoading,
      contextError,
      reloadContext,
      refreshVersion,
      triggerRefresh,
      assistantOpen,
      openAssistant,
      closeAssistant,
      assistantPrefill,
      clearAssistantPrefill,
      connectionDialogOpen,
      setConnectionDialogOpen,
      offlineDrafts: visibleDrafts,
      queueOfflineDraft,
      syncOfflineDraft,
      removeOfflineDraft,
      clearSyncedOfflineDrafts,
      notify,
      toasts,
      dismissToast,
    }),
    [
      route,
      navigate,
      inventoryLowStockFilter,
      client,
      dataSourceMode,
      switchDataSourceMode,
      theme,
      toggleTheme,
      isOnline,
      authToken,
      setAuthToken,
      clearSession,
      user,
      business,
      backendHealth,
      contextLoading,
      contextError,
      reloadContext,
      refreshVersion,
      triggerRefresh,
      assistantOpen,
      openAssistant,
      closeAssistant,
      assistantPrefill,
      clearAssistantPrefill,
      connectionDialogOpen,
      visibleDrafts,
      queueOfflineDraft,
      syncOfflineDraft,
      removeOfflineDraft,
      clearSyncedOfflineDrafts,
      notify,
      toasts,
      dismissToast,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
