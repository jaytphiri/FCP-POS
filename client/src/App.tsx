import { useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { useAuthStore } from './store/authStore';
import Login from './pages/Login';
import Layout from './components/Layout';
import OTCPos from './pages/OTCPos';
import DispensePage from './pages/DispensePage';
import DispenseForm from './pages/DispenseForm';
import AdminProducts from './pages/AdminProducts';
import AdminUsers from './pages/AdminUsers';
import AdminInventory from './pages/AdminInventory';
import AdminStockTake from './pages/AdminStockTake';
import Reports from './pages/Reports';
import Dashboard from './pages/Dashboard';
import CreditPayments from './pages/CreditPayments';
import AdminSuppliers from './pages/AdminSuppliers';
import ErrorBoundary from './components/ErrorBoundary';
function ProtectedRoute({ children, roles }: { children: React.ReactNode; roles?: string[] }) {
  const { user } = useAuthStore();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  const { loadFromStorage, isLoading, user } = useAuthStore();

  useEffect(() => {
    loadFromStorage();
  }, []);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-xl text-gray-500">Loading...</div>
      </div>
    );
  }

  // Determine default route based on role
  const getDefaultRoute = () => {
    if (!user) return '/login';
    switch (user.role) {
      case 'OTC_CASHIER': return '/pos';
      case 'PHARMACIST': return '/dispense';
      default: return '/dashboard';
    }
  };

  return (
    <>
      <Toaster position="top-right" />
      <Routes>
        <Route path="/login" element={user ? <Navigate to={getDefaultRoute()} /> : <Login />} />
        <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
          <Route index element={<Navigate to={getDefaultRoute()} replace />} />
          <Route path="dashboard" element={<ProtectedRoute roles={['ADMIN', 'MANAGER']}><ErrorBoundary><Dashboard /></ErrorBoundary></ProtectedRoute>} />
          <Route path="pos" element={<ProtectedRoute roles={['ADMIN', 'OTC_CASHIER', 'MANAGER']}><OTCPos /></ProtectedRoute>} />
          <Route path="dispense" element={<ProtectedRoute roles={['ADMIN', 'PHARMACIST']}><DispensePage /></ProtectedRoute>} />
          <Route path="dispense/new" element={<ProtectedRoute roles={['ADMIN', 'PHARMACIST']}><DispenseForm /></ProtectedRoute>} />
          <Route path="dispense/:id/edit" element={<ProtectedRoute roles={['ADMIN', 'PHARMACIST']}><DispenseForm /></ProtectedRoute>} />
          <Route path="products" element={<ProtectedRoute roles={['ADMIN']}><AdminProducts /></ProtectedRoute>} />
          <Route path="users" element={<ProtectedRoute roles={['ADMIN']}><AdminUsers /></ProtectedRoute>} />
          <Route path="inventory" element={<ProtectedRoute roles={['ADMIN', 'MANAGER']}><AdminInventory /></ProtectedRoute>} />
          <Route path="stocktake" element={<ProtectedRoute roles={['ADMIN']}><AdminStockTake /></ProtectedRoute>} />
          <Route path="reports" element={<ProtectedRoute roles={['ADMIN', 'MANAGER', 'PHARMACIST']}><Reports /></ProtectedRoute>} />
          <Route path="credit" element={<ProtectedRoute roles={['ADMIN', 'MANAGER', 'OTC_CASHIER']}><CreditPayments /></ProtectedRoute>} />
          <Route path="suppliers" element={<ProtectedRoute roles={['ADMIN']}><AdminSuppliers /></ProtectedRoute>} />
        </Route>
      </Routes>
    </>
  );
}
