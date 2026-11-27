import React, { useState } from 'react';
import {
  ArrowDownToLine,
  BarChart3,
  Boxes,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  Moon,
  Package,
  ReceiptIndianRupee,
  Settings,
  Settings2,
  Sun,
  Truck,
  WifiOff,
  X,
} from 'lucide-react';
import { useWorkspace, type PageRoute } from '../../context/WorkspaceContext';
import { PWAInstallButton } from '../ui/PWAInstallButton';

interface NavItem {
  id: PageRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const CORE_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'products', label: 'Products', icon: Package },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'suppliers', label: 'Suppliers', icon: Truck },
  { id: 'purchases', label: 'Purchases', icon: ArrowDownToLine },
  { id: 'sales', label: 'Sales', icon: ReceiptIndianRupee },
  { id: 'history', label: 'Sales history', icon: ReceiptIndianRupee },
];

const PLATFORM_NAV_ITEMS: NavItem[] = [
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'gst', label: 'GST products', icon: ReceiptIndianRupee },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const ROUTE_TITLES: Record<PageRoute, string> = {
  dashboard: 'Dashboard',
  products: 'Products',
  inventory: 'Inventory',
  suppliers: 'Suppliers',
  purchases: 'Purchases',
  sales: 'Sales',
  history: 'Sales history',
  reports: 'Reports',
  analytics: 'Analytics',
  gst: 'GST products',
  settings: 'Settings',
};

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const {
    route,
    navigate,
    business,
    user,
    dataSourceMode,
    switchDataSourceMode,
    theme,
    toggleTheme,
    isOnline,
    offlineDrafts,
    openAssistant,
    setConnectionDialogOpen,
    toasts,
    dismissToast,
    clearSession,
  } = useWorkspace();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const isSalesStaff = dataSourceMode === 'live' && user?.role === 'cashier';
  const isAdmin = dataSourceMode === 'live' && user?.role === 'owner';
  const visibleCore = CORE_NAV_ITEMS.filter(item => isSalesStaff ? ['sales', 'history'].includes(item.id) : isAdmin ? item.id !== 'sales' : true);
  const visiblePlatform = isSalesStaff ? PLATFORM_NAV_ITEMS.filter(item => item.id === 'analytics' || item.id === 'settings') : PLATFORM_NAV_ITEMS;
  const pendingDraftCount = offlineDrafts.filter((d) => d.status !== 'synced').length;

  const handleSelectNav = (id: PageRoute) => {
    navigate(id);
    setMobileNavOpen(false);
  };

  const renderNavButton = (item: NavItem) => {
    const Icon = item.icon;
    const active = route === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleSelectNav(item.id)}
        className={`workspace-nav-item flex w-full items-center justify-between gap-2 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
          active
            ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
        }`}
      >
        <span className="flex items-center gap-3 min-w-0">
          <Icon
            className={`h-4 w-4 shrink-0 ${
              active
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-400 dark:text-slate-500'
            }`}
            aria-hidden="true"
          />
          <span className="truncate">{item.label}</span>
        </span>
        {item.id === 'settings' && pendingDraftCount > 0 ? (
          <span className="text-xs font-mono text-amber-700 dark:text-amber-400 tabular-nums-ledger">
            {pendingDraftCount}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:flex">
      {/* Desktop Left Navigation Rail */}
      <aside className="workspace-sidebar hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white dark:lg:border-slate-800 dark:lg:bg-slate-900">
        <div className="workspace-brand flex h-16 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => navigate(isSalesStaff ? 'sales' : 'dashboard')}
            className="brand-wordmark text-left text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap cursor-pointer"
          >
            <span className="brand-symbol" aria-hidden="true"><Boxes size={19} strokeWidth={2.2} /></span>
            <span>Tallyporter<small>STORE WORKSPACE</small></span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 space-y-1 px-3 py-4"><p className="nav-section-label">WORKSPACE</p>
          {visibleCore.map(renderNavButton)}
          <div className="my-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <p className="nav-section-label">MANAGE</p>{visiblePlatform.map(renderNavButton)}
          </div>
        </nav>

        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <div className="space-y-1">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {business?.name ?? 'Retail Workspace'}
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {user?.name ?? 'Store Owner'}
              {business?.currency ? ` · ${business.currency}` : ''}
            </p>
          </div>
          {isSalesStaff && <button type="button" onClick={clearSession} className="mt-2 text-xs text-emerald-700">Sign out</button>}
          {!isSalesStaff && <button
            type="button"
            onClick={() => setConnectionDialogOpen(true)}
            className="mt-3 flex w-full items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700/70 transition-colors whitespace-nowrap cursor-pointer"
          >
            <span>{dataSourceMode === 'demo' ? 'Sample Store Preview' : 'Live API Mode'}</span>
            <Settings2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
          </button>}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-slate-950/45"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          onClick={() => setMobileNavOpen(false)}
        >
          <div
            className="flex h-full w-72 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
              <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Tallyporter
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Moon className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {visibleCore.map(renderNavButton)}
              <div className="my-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                <p className="nav-section-label">MANAGE</p>{visiblePlatform.map(renderNavButton)}
              </div>
            </nav>
            <div className="border-t border-slate-200 p-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setConnectionDialogOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <span>{dataSourceMode === 'demo' ? 'Sample Store Preview' : 'API & Auth Settings'}</span>
                <Settings2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract */}
        <header className="workspace-topbar sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 sm:px-6 lg:px-8 print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-500 dark:text-slate-400 sm:inline whitespace-nowrap">
                {business?.name ?? 'Tallyporter'}
              </span>
              <span className="hidden text-slate-300 dark:text-slate-700 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                {isSalesStaff && !['sales', 'history', 'analytics', 'settings'].includes(route) ? 'Sales' : ROUTE_TITLES[route]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />

            {isSalesStaff ? <button type="button" onClick={clearSession} className="rounded border border-slate-300 px-3 py-2 text-xs">Sign out</button> : <>
            <button
              type="button"
              onClick={() => setConnectionDialogOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              {dataSourceMode === 'demo' ? 'Sample Preview' : 'API Connection'}
            </button>

            <button
              type="button"
              onClick={() => openAssistant()}
              className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Ask Assistant</span>
            </button>
            </>}
          </div>
        </header>

        {/* Offline Connectivity Banner */}
        {!isOnline ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-950 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-100 sm:px-6 lg:px-8 print:hidden">
            <p className="flex items-center gap-2">
              <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                <span className="font-semibold">Browser Offline</span>
                {' · '}
                Live API calls will fail until connectivity returns. Use the local parser & draft queue in Workspace & Offline.
              </span>
            </p>
            {!isSalesStaff && <button
              type="button"
              onClick={() => navigate('settings')}
              className="font-semibold underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Offline Drafts
            </button>}
          </div>
        ) : null}

        {/* Explicit Demo Preview Banner when active */}
        {dataSourceMode === 'demo' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100 sm:px-6 lg:px-8 print:hidden">
            <p>
              <span className="font-semibold">Sample Store Preview active</span>
              {' · '}
              Showing isolated frontend sample data. Records created here are not persisted to the backend.
            </p>
            <button
              type="button"
              onClick={() => switchDataSourceMode('live')}
              className="font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-950 dark:text-amber-200 dark:hover:text-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Switch back to Live API
            </button>
          </div>
        ) : null}

        <main className="workspace-content mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      {/* Toast Notifications */}
      {toasts.length > 0 ? (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0 print:hidden"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm shadow-sm ${
                toast.tone === 'error'
                  ? 'border-red-200 bg-red-50 text-red-950 dark:border-red-900/60 dark:bg-red-950 dark:text-red-100'
                  : toast.tone === 'info'
                    ? 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950 dark:text-emerald-100'
              }`}
            >
              <p className="font-medium">{toast.title}</p>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="rounded p-0.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
