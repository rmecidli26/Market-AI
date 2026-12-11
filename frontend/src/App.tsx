import { Navigate, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from './auth/AuthContext';
import Layout from './components/Layout';
import { Spinner } from './components/ui';
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from './pages/AuthPages';
import DashboardPage from './pages/DashboardPage';
import ProductsPage from './pages/ProductsPage';
import InventoryPage from './pages/InventoryPage';
import SalesPage from './pages/SalesPage';
import RecommendationsPage from './pages/RecommendationsPage';
import BoycottPage from './pages/BoycottPage';
import CompetitorsPage from './pages/CompetitorsPage';
import ImportExportPage from './pages/ImportExportPage';
import AnalyticsPage from './pages/AnalyticsPage';
import NotificationsPage from './pages/NotificationsPage';
import UsersPage from './pages/UsersPage';
import SettingsPage from './pages/SettingsPage';
import AuditPage from './pages/AuditPage';
import WarehousePage from './pages/WarehousePage';
import AddStockPage from './pages/AddStockPage';
import StatisticsPage from './pages/StatisticsPage';
import CategoriesPage from './pages/CategoriesPage';
import DiscountsPage from './pages/DiscountsPage';
import ExpirationPage from './pages/ExpirationPage';
import PowerBIPage from './pages/PowerBIPage';
import ReportsPage from './pages/ReportsPage';

/** Signed-in users only; `perm` hides a page from roles without that permission (the API checks it again). */
function Protected({ children, perm }: { children: ReactNode; perm?: string }) {
  const { user, loading, can } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (perm && !can(perm)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<Protected><Layout /></Protected>}>
        <Route index element={<DashboardPage />} />
        <Route path="products" element={<ProductsPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="discounts" element={<DiscountsPage />} />
        <Route path="expiration" element={<ExpirationPage />} />
        <Route path="powerbi" element={<Protected perm="reports.read"><PowerBIPage /></Protected>} />
        <Route path="reports" element={<Protected perm="reports.read"><ReportsPage /></Protected>} />
        <Route path="inventory" element={<InventoryPage />} />
        <Route path="warehouse" element={<WarehousePage />} />
        <Route path="warehouse/add" element={<Protected perm="inventory.write"><AddStockPage /></Protected>} />
        <Route path="statistics" element={<Protected perm="reports.read"><StatisticsPage /></Protected>} />
        <Route path="sales" element={<SalesPage />} />
        <Route path="recommendations" element={<RecommendationsPage />} />
        <Route path="boycott" element={<BoycottPage />} />
        <Route path="competitors" element={<CompetitorsPage />} />
        <Route path="import-export" element={<ImportExportPage />} />
        <Route path="analytics" element={<Protected perm="reports.read"><AnalyticsPage /></Protected>} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="users" element={<Protected perm="users.manage"><UsersPage /></Protected>} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="audit" element={<Protected perm="audit.read"><AuditPage /></Protected>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
