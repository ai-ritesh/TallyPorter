import { MonthlyAnalytics } from './components/analytics/MonthlyAnalytics';
import { GstProducts } from './components/analytics/GstProducts';
import { AuthScreen } from './components/auth/AuthScreen';
import { AssistantDrawer } from './components/assistant/AssistantDrawer';
import { ApiConnectionDialog } from './components/layout/ApiConnectionDialog';
import { WorkspaceShell } from './components/layout/WorkspaceShell';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { DashboardPage } from './pages/DashboardPage';
import { InventoryPage } from './pages/InventoryPage';
import { ProductsPage } from './pages/ProductsPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { ReportsPage } from './pages/ReportsPage';
import { SalesPage } from './pages/SalesPage';
import { SettingsPage } from './pages/SettingsPage';
import { SuppliersPage } from './pages/SuppliersPage';

function ActiveRouteView() {
  const { route, user, dataSourceMode } = useWorkspace();
  if (dataSourceMode === "live" && user?.role === "cashier" && !["sales", "history", "analytics", "settings"].includes(route)) return <SalesPage />;
  if (dataSourceMode === "live" && user?.role === "owner" && route === "sales") return <SalesPage historyOnly />;

  switch (route) {
    case 'products':
      return <ProductsPage />;
    case 'inventory':
      return <InventoryPage />;
    case 'suppliers':
      return <SuppliersPage />;
    case 'purchases':
      return <PurchasesPage />;
    case 'sales':
      return <SalesPage />;
    case 'history':
      return <SalesPage historyOnly />;
    case 'analytics':
      return <MonthlyAnalytics />;
    case 'gst':
      return <GstProducts />;
    case 'reports':
      return <ReportsPage />;
    case 'settings':
      return <SettingsPage />;
    case 'dashboard':
    default:
      return <DashboardPage />;
  }
}

function Workspace() {
  const { dataSourceMode, contextLoading, contextError } = useWorkspace();
  if (dataSourceMode === 'live' && !contextLoading && contextError?.status === 401) {
    return <AuthScreen />;
  }
  return (
    <WorkspaceShell>
      <ActiveRouteView />
    </WorkspaceShell>
  );
}

export default function App() {
  return (
    <WorkspaceProvider>
      <Workspace />
      <AssistantDrawer />
      <ApiConnectionDialog />
    </WorkspaceProvider>
  );
}
