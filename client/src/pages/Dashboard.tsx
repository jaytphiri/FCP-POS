/**
 * ADVANCED DASHBOARD
 * Real-time KPIs, 7-day revenue trend, top products,
 * smart stock alerts, payment breakdown.
 */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import { format, parseISO } from 'date-fns';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';

// ── Types matching actual API response ────────────────────────────────────────
interface TodaySnap {
  transactionCount: number;
  totalRevenue: string;
  totalProfit: string;
  totalTax: string;
  totalDiscount: string;
  cashSales: string;
  cardSales: string;
  mobileSales: string;
  creditSales: string;
  avgTransaction: string;
  grossMargin: string;
}

interface TrendItem {
  date: string;
  totalRevenue: string;
  totalProfit: string;
  transactionCount: number;
}

interface DashboardSummary {
  today: TodaySnap | null;
  trend: TrendItem[];
  monthly: {
    totalRevenue: string | null;
    totalProfit: string | null;
    totalTax: string | null;
    transactionCount: number | null;
  };
  alerts: Record<string, number>;
}

interface SmartAlert {
  id: string; urgency: string; productId: string; productName: string;
  currentStock: number; reorderPoint: number; daysUntilStockout: number | null;
  suggestedOrderQty: number;
}

interface TopProduct {
  productId: string; name: string; sku: string; qtySold: number;
  revenue: number; profit: number;
}

// ── Helpers ────────────────────────────────────────────────────────────────────
const n = (v: string | number | null | undefined): number => {
  if (v == null) return 0;
  return typeof v === 'number' ? v : parseFloat(v) || 0;
};

const fmt = (v: number, decimals = 2) =>
  v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const URGENCY_COLORS: Record<string, string> = {
  CRITICAL: '#ef4444', HIGH: '#f97316', MEDIUM: '#eab308', LOW: '#22c55e',
};
const PIE_COLORS = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b'];

// ── Sub-components ─────────────────────────────────────────────────────────────
function KpiCard({ label, value, sub, trend, color = 'text-gray-900' }: {
  label: string; value: string; sub?: string; trend?: number; color?: string;
}) {
  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
      <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">{label}</p>
      <p className={`text-2xl font-bold mt-1 ${color}`}>{value}</p>
      {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
      {trend !== undefined && (
        <p className={`text-xs font-medium mt-1 ${trend >= 0 ? 'text-green-600' : 'text-red-500'}`}>
          {trend >= 0 ? '▲' : '▼'} {Math.abs(trend).toFixed(1)}% vs prev day
        </p>
      )}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">{children}</h2>;
}

function AlertBadge({ urgency }: { urgency: string }) {
  const colors: Record<string, string> = {
    CRITICAL: 'bg-red-100 text-red-700', HIGH: 'bg-orange-100 text-orange-700',
    MEDIUM: 'bg-yellow-100 text-yellow-700', LOW: 'bg-green-100 text-green-700',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ${colors[urgency] ?? 'bg-gray-100 text-gray-600'}`}>
      {urgency}
    </span>
  );
}

// ── Main Component ─────────────────────────────────────────────────────────────
export default function Dashboard() {
  const { config } = useAuthStore();
  const qc = useQueryClient();
  const currency = config?.currency.symbol ?? 'MK';
  const [alertFilter, setAlertFilter] = useState('ALL');
  const [topRange, setTopRange] = useState(7);

  const { data: summary, isLoading: summaryLoading } = useQuery<DashboardSummary>({
    queryKey: ['dashboard-summary'],
    queryFn: () => api.get('/analytics/dashboard-summary').then((r) => r.data),
    refetchInterval: 60 * 1000,
  });

  const { data: alertsRaw, isLoading: alertsLoading } = useQuery<SmartAlert[]>({
    queryKey: ['smart-stock'],
    queryFn: () => api.get('/analytics/smart-stock').then((r) => r.data),
    refetchInterval: 2 * 60 * 1000,
  });

  const { data: topData } = useQuery<TopProduct[]>({
    queryKey: ['top-products', topRange],
    queryFn: () => api.get('/analytics/top-products', { params: { days: topRange, limit: 10 } }).then((r) => r.data),
  });

  const dismissAlert = useMutation({
    mutationFn: (id: string) => api.post(`/analytics/smart-stock/${id}/dismiss`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['smart-stock'] }),
  });

  const recompute = useMutation({
    mutationFn: () => api.post('/analytics/recompute'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      qc.invalidateQueries({ queryKey: ['top-products'] });
      qc.invalidateQueries({ queryKey: ['smart-stock'] });
    },
  });

  // Derived values from the actual response shape
  const today = summary?.today;
  const revenue = n(today?.totalRevenue);
  const profit = n(today?.totalProfit);
  const transactions = today?.transactionCount ?? 0;
  const avgTx = n(today?.avgTransaction);
  const margin = n(today?.grossMargin);
  const mtdRevenue = n(summary?.monthly?.totalRevenue);
  const mtdProfit = n(summary?.monthly?.totalProfit);
  const mtdTx = summary?.monthly?.transactionCount ?? 0;

  // Trend from previous day (last item before today in trend array)
  const trendArr = summary?.trend ?? [];
  const prevDay = trendArr.length >= 2 ? trendArr[trendArr.length - 2] : null;
  const revTrend = prevDay && n(prevDay.totalRevenue) > 0
    ? ((revenue - n(prevDay.totalRevenue)) / n(prevDay.totalRevenue)) * 100
    : undefined;

  const trendData = trendArr.map((d) => ({
    label: format(parseISO(d.date), 'EEE dd'),
    revenue: n(d.totalRevenue),
    profit: n(d.totalProfit),
    transactions: d.transactionCount,
  }));

  const paymentData = today
    ? [
        { name: 'Cash',   value: n(today.cashSales)   },
        { name: 'Card',   value: n(today.cardSales)   },
        { name: 'Mobile', value: n(today.mobileSales) },
        { name: 'Credit', value: n(today.creditSales) },
      ].filter((d) => d.value > 0)
    : [];

  const alerts: SmartAlert[] = Array.isArray(alertsRaw) ? alertsRaw : [];
  const critCount = alerts.filter((a) => a.urgency === 'CRITICAL').length;
  const highCount = alerts.filter((a) => a.urgency === 'HIGH').length;
  const filteredAlerts = alerts.filter((a) => alertFilter === 'ALL' || a.urgency === alertFilter);

  return (
    <div className="p-4 max-w-[1600px] mx-auto space-y-6">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Business Dashboard</h1>
          <p className="text-xs text-gray-400 mt-0.5">{format(new Date(), 'EEEE, d MMMM yyyy')}</p>
        </div>
        <button
          onClick={() => recompute.mutate()}
          disabled={recompute.isPending}
          className="px-3 py-1.5 text-xs font-medium bg-pharmacy text-white rounded-lg hover:opacity-90 disabled:opacity-50 transition"
        >
          {recompute.isPending ? 'Refreshing...' : 'Refresh Analytics'}
        </button>
      </div>

      {/* KPI Cards */}
      {summaryLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="bg-gray-100 rounded-xl h-24 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <KpiCard label="Today's Revenue" value={`${currency} ${fmt(revenue)}`}
            sub={`MTD: ${currency} ${fmt(mtdRevenue)}`} trend={revTrend} color="text-blue-700" />
          <KpiCard label="Gross Profit" value={`${currency} ${fmt(profit)}`}
            sub={`Margin: ${fmt(margin, 1)}%`} color="text-green-700" />
          <KpiCard label="Transactions" value={String(transactions)}
            sub={`MTD: ${mtdTx} txns`} />
          <KpiCard label="Avg Transaction" value={`${currency} ${fmt(avgTx)}`} />
          <KpiCard label="Critical Alerts" value={String(critCount)}
            sub={`${highCount} high priority`}
            color={critCount > 0 ? 'text-red-600' : 'text-gray-900'} />
          <KpiCard label="MTD Profit" value={`${currency} ${fmt(mtdProfit)}`}
            sub={`${mtdTx} transactions`} color="text-purple-700" />
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

        {/* 7-Day Trend */}
        <div className="lg:col-span-2 bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <SectionTitle>7-Day Revenue & Profit Trend</SectionTitle>
          {trendData.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-gray-400 text-sm">
              No snapshot data yet — analytics pipeline runs at 01:00 daily.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={trendData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={60}
                  tickFormatter={(v) => `${currency}${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`} />
                <Tooltip formatter={(v: number, name: string) => [`${currency} ${fmt(v)}`, name]} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="revenue" stroke="#3b82f6" strokeWidth={2}
                  dot={{ r: 3 }} activeDot={{ r: 5 }} name="Revenue" />
                <Line type="monotone" dataKey="profit" stroke="#10b981" strokeWidth={2}
                  dot={{ r: 3 }} activeDot={{ r: 5 }} name="Profit" />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Payment Breakdown */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <SectionTitle>Today's Payment Methods</SectionTitle>
          {paymentData.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-gray-400 text-sm">No sales today</div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={180}>
                <PieChart>
                  <Pie data={paymentData} cx="50%" cy="50%" innerRadius={50} outerRadius={80}
                    paddingAngle={3} dataKey="value">
                    {paymentData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                  </Pie>
                  <Tooltip formatter={(v: number) => `${currency} ${fmt(v)}`} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-1 mt-1">
                {paymentData.map((d, i) => (
                  <div key={d.name} className="flex justify-between items-center text-xs">
                    <div className="flex items-center gap-1.5">
                      <div className="w-2.5 h-2.5 rounded-full" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                      <span className="text-gray-600">{d.name}</span>
                    </div>
                    <span className="font-medium text-gray-800">{currency} {fmt(d.value)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Top Products + Smart Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Top Products */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <div className="flex items-center justify-between mb-3">
            <SectionTitle>Top Products by Revenue</SectionTitle>
            <select value={topRange} onChange={(e) => setTopRange(Number(e.target.value))}
              className="text-xs border border-gray-200 rounded px-2 py-1 text-gray-600">
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          </div>
          {!topData || topData.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-gray-400 text-sm">
              No velocity data yet — will populate after first sales.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart
                data={topData.slice(0, 8).map((p: TopProduct) => ({
                  name: p.name.length > 16 ? p.name.slice(0, 16) + '…' : p.name,
                  revenue: n(p.revenue), profit: n(p.profit),
                }))}
                margin={{ top: 0, right: 10, left: 0, bottom: 0 }} layout="vertical"
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10 }}
                  tickFormatter={(v) => `${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={110} />
                <Tooltip formatter={(v: number, name: string) => [`${currency} ${fmt(v)}`, name]} />
                <Legend wrapperStyle={{ fontSize: 10 }} />
                <Bar dataKey="revenue" fill="#3b82f6" name="Revenue" radius={[0, 3, 3, 0]} />
                <Bar dataKey="profit" fill="#10b981" name="Profit" radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Smart Stock Alerts */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <SectionTitle>Smart Stock Alerts</SectionTitle>
            <div className="flex gap-1">
              {(['ALL', 'CRITICAL', 'HIGH', 'MEDIUM'] as const).map((f) => (
                <button key={f} onClick={() => setAlertFilter(f)}
                  className={`text-xs px-2 py-0.5 rounded-full font-medium transition-colors ${
                    alertFilter === f ? 'bg-pharmacy text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}>
                  {f}
                </button>
              ))}
            </div>
          </div>
          {alertsLoading ? (
            <div className="flex-1 flex items-center justify-center text-gray-400 text-sm">Loading alerts…</div>
          ) : filteredAlerts.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center">
                <div className="text-2xl mb-1">✓</div>
                <div className="text-sm text-gray-400">All products well-stocked</div>
              </div>
            </div>
          ) : (
            <div className="space-y-2 overflow-y-auto max-h-72 pr-1">
              {filteredAlerts.map((alert) => (
                <div key={alert.id} className="flex items-start justify-between p-2.5 rounded-lg border"
                  style={{ borderLeftColor: URGENCY_COLORS[alert.urgency] ?? '#ccc', borderLeftWidth: 3 }}>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <AlertBadge urgency={alert.urgency} />
                      <span className="text-sm font-medium text-gray-800 truncate">{alert.productName}</span>
                    </div>
                    <div className="text-xs text-gray-500 space-x-2">
                      <span>Stock: <strong>{alert.currentStock}</strong></span>
                      <span>ROP: {alert.reorderPoint}</span>
                      {alert.daysUntilStockout !== null && (
                        <span className="text-red-500 font-medium">
                          {alert.daysUntilStockout <= 0 ? 'Stockout now!' : `${alert.daysUntilStockout}d left`}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-blue-600 mt-0.5">
                      Suggested order: <strong>{alert.suggestedOrderQty} units</strong>
                    </div>
                  </div>
                  <button onClick={() => dismissAlert.mutate(alert.id)} disabled={dismissAlert.isPending}
                    className="ml-2 text-xs text-gray-400 hover:text-gray-600 shrink-0" title="Dismiss">✕</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Transaction Volume (7-day) */}
      {trendData.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <SectionTitle>Daily Transaction Volume (7 Days)</SectionTitle>
          <ResponsiveContainer width="100%" height={120}>
            <BarChart data={trendData} margin={{ top: 0, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} width={30} allowDecimals={false} />
              <Tooltip formatter={(v: number) => [v, 'Transactions']} />
              <Bar dataKey="transactions" fill="#8b5cf6" name="Transactions" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

    </div>
  );
}
