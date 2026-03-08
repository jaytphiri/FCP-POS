import { useEffect } from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { useDaySessionStore } from '../store/daySessionStore';
import DayBar from './DayBar';

const NAV_ITEMS: Record<string, { label: string; path: string; roles: string[] }[]> = {
  main: [
    { label: 'Dashboard', path: '/dashboard', roles: ['ADMIN', 'MANAGER'] },
    { label: 'OTC POS', path: '/pos', roles: ['ADMIN', 'OTC_CASHIER', 'MANAGER'] },
    { label: 'Credits', path: '/credit', roles: ['ADMIN', 'MANAGER', 'OTC_CASHIER'] },
    { label: 'Dispense', path: '/dispense', roles: ['ADMIN', 'PHARMACIST'] },
  ],
  admin: [
    { label: 'Products', path: '/products', roles: ['ADMIN'] },
    { label: 'Inventory', path: '/inventory', roles: ['ADMIN', 'MANAGER'] },
    { label: 'Stock Take', path: '/stocktake', roles: ['ADMIN'] },
    { label: 'Suppliers', path: '/suppliers', roles: ['ADMIN'] },
    { label: 'Users', path: '/users', roles: ['ADMIN'] },
    { label: 'Reports', path: '/reports', roles: ['ADMIN', 'MANAGER', 'PHARMACIST'] },
  ],
};

export default function Layout() {
  const { user, logout } = useAuthStore();
  const { fetchStatus } = useDaySessionStore();
  const location = useLocation();

  useEffect(() => {
    if (user) fetchStatus();
  }, [user]);

  if (!user) return null;

  const visibleMain = NAV_ITEMS.main.filter((n) => n.roles.includes(user.role));
  const visibleAdmin = NAV_ITEMS.admin.filter((n) => n.roles.includes(user.role));

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-pharmacy text-white shadow-lg">
        <div className="max-w-full mx-auto px-4 py-2 flex items-center justify-between">
          <div className="flex items-center gap-6">
            <h1 className="text-lg font-bold tracking-wide">FCP POS</h1>
            <nav className="flex gap-1">
              {visibleMain.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    location.pathname === item.path
                      ? 'bg-white/20 text-white'
                      : 'text-white/80 hover:bg-white/10'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
              {visibleAdmin.length > 0 && (
                <span className="mx-2 border-l border-white/30" />
              )}
              {visibleAdmin.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    location.pathname === item.path
                      ? 'bg-white/20 text-white'
                      : 'text-white/80 hover:bg-white/10'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-sm text-white/80">
              <span className="font-medium text-white">{user.fullName}</span>
              <span className="mx-1">|</span>
              <span>{user.role.replace('_', ' ')}</span>
              <span className="mx-1">|</span>
              <span>{user.branchName}</span>
            </div>
            <button
              onClick={logout}
              className="px-3 py-1 text-sm bg-white/10 hover:bg-white/20 rounded-md transition-colors"
            >
              Logout
            </button>
          </div>
        </div>
      </header>
      <main className="flex-1 overflow-auto">
        <Outlet />
      </main>
      {/* Persistent bottom bar for SOD/EOD/Shift management */}
      <DayBar />
    </div>
  );
}
