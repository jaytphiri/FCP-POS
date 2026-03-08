import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { n } from '../utils/num';

export default function Reports() {
  const { config, user } = useAuthStore();
  const [tab, setTab] = useState<string>('sales');
  const [from, setFrom] = useState(new Date().toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [groupBy, setGroupBy] = useState('day');
  const [alertDays, setAlertDays] = useState('90');
  const [data, setData] = useState<any>(null);

  const currency = config?.currency.symbol || '$';

  const tabs = [
    { id: 'sales', label: 'Sales Summary', roles: ['ADMIN', 'MANAGER'] },
    { id: 'financial', label: 'Financial Overview', roles: ['ADMIN', 'MANAGER'] },
    { id: 'by-product', label: 'By Product', roles: ['ADMIN', 'MANAGER'] },
    { id: 'by-category', label: 'By Category', roles: ['ADMIN', 'MANAGER'] },
    { id: 'top', label: 'Top Sellers', roles: ['ADMIN', 'MANAGER'] },
    { id: 'slow', label: 'Slow/Dormant', roles: ['ADMIN', 'MANAGER'] },
    { id: 'expiry', label: 'Expiry Report', roles: ['ADMIN', 'MANAGER', 'PHARMACIST'] },
    { id: 'stocktake', label: 'Stock Take Flow', roles: ['ADMIN'] },
    { id: 'zreport', label: 'Z Report', roles: ['ADMIN', 'MANAGER'] },
    { id: 'dispense', label: 'Dispense Report', roles: ['ADMIN', 'PHARMACIST', 'MANAGER'] },
    { id: 'audit', label: 'Audit Log', roles: ['ADMIN'] },
  ].filter((t) => t.roles.includes(user!.role));

  const fetchReport = async () => {
    try {
      let res;
      switch (tab) {
        case 'sales':
          res = await api.get('/reports/sales-summary', { params: { from, to, groupBy } });
          break;
        case 'financial':
          res = await api.get('/reports/financial-overview', { params: { from, to } });
          break;
        case 'by-product':
          res = await api.get('/reports/financial-by-product', { params: { from, to } });
          break;
        case 'by-category':
          res = await api.get('/reports/sales-by-category', { params: { from, to } });
          break;
        case 'top':
          res = await api.get('/reports/top-sellers', { params: { from, to, limit: 30 } });
          break;
        case 'slow':
          res = await api.get('/reports/slow-sellers', { params: { sinceDays: 30, limit: 30 } });
          break;
        case 'expiry':
          res = await api.get('/reports/expiry-report', { params: { alertDays } });
          break;
        case 'stocktake':
          res = await api.get('/stocktake/inter-report');
          break;
        case 'zreport':
          res = await api.get('/sales/reports/z-report', { params: { date: from } });
          break;
        case 'dispense':
          res = await api.get('/reports/dispense-report', { params: { from, to } });
          break;
        case 'audit':
          res = await api.get('/reports/audit-log', { params: { from, to, limit: 200 } });
          break;
      }
      setData(res?.data);
    } catch {
      toast.error('Failed to load report');
    }
  };

  useEffect(() => { fetchReport(); }, [tab, from, to, groupBy, alertDays]);

  const handleExport = async (type: string) => {
    try {
      const response = await api.get(`/reports/export/${type}`, {
        params: { from, to },
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${type}-export.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error('Export failed');
    }
  };

  return (
    <div className="p-4 max-w-7xl mx-auto">
      <h1 className="text-2xl font-bold mb-4">Reports & Analytics</h1>

      {/* Tabs */}
      <div className="flex gap-2 mb-4 flex-wrap">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => { setTab(t.id); setData(null); }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium ${tab === t.id ? 'bg-pharmacy text-white' : 'bg-gray-100 hover:bg-gray-200'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-3 mb-4 items-end flex-wrap">
        {tab !== 'expiry' && (
          <>
            <div>
              <label className="block text-sm font-medium mb-1">From</label>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">To</label>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input" />
            </div>
          </>
        )}
        {tab === 'sales' && (
          <div>
            <label className="block text-sm font-medium mb-1">Group By</label>
            <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)} className="input">
              <option value="day">Day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
            </select>
          </div>
        )}
        {tab === 'expiry' && (
          <div>
            <label className="block text-sm font-medium mb-1">Alert Period (days)</label>
            <select value={alertDays} onChange={(e) => setAlertDays(e.target.value)} className="input">
              <option value="30">30 days</option>
              <option value="60">60 days</option>
              <option value="90">90 days</option>
              <option value="180">6 months</option>
              <option value="365">1 year</option>
            </select>
          </div>
        )}
        <button onClick={fetchReport} className="btn-primary">Refresh</button>
        <button onClick={() => handleExport('sales')} className="btn-secondary text-sm">Export Sales CSV</button>
        <button onClick={() => handleExport('inventory')} className="btn-secondary text-sm">Export Inventory CSV</button>
      </div>

      {/* Report Content */}
      {!data ? (
        <div className="text-center py-8 text-gray-400">Loading...</div>

      ) : tab === 'financial' && data.salesMetrics ? (
        /* ==================== FINANCIAL OVERVIEW ==================== */
        <div>
          <div className="grid grid-cols-4 gap-4 mb-4">
            <div className="card"><div className="text-sm text-gray-500">Total Revenue</div><div className="text-2xl font-bold">{currency}{n(data.salesMetrics.totalRevenue).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Cost of Goods Sold</div><div className="text-2xl font-bold text-red-600">{currency}{n(data.salesMetrics.totalCostOfGoods).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Gross Profit</div><div className="text-2xl font-bold text-green-600">{currency}{n(data.salesMetrics.grossProfit).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Gross Margin</div><div className="text-2xl font-bold text-blue-600">{n(data.salesMetrics.grossMargin).toFixed(1)}%</div></div>
          </div>
          <div className="grid grid-cols-4 gap-4 mb-6">
            <div className="card"><div className="text-sm text-gray-500">Transactions</div><div className="text-xl font-bold">{data.salesMetrics.transactionCount}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Avg Transaction</div><div className="text-xl font-bold">{currency}{n(data.salesMetrics.averageTransaction).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Total Tax</div><div className="text-xl font-bold">{currency}{n(data.salesMetrics.totalTax).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Total Discount</div><div className="text-xl font-bold">{currency}{n(data.salesMetrics.totalDiscount).toFixed(2)}</div></div>
          </div>

          {/* Inventory Value */}
          <h3 className="text-lg font-bold mb-2">Current Inventory Value</h3>
          <div className="grid grid-cols-3 gap-4 mb-6">
            <div className="card"><div className="text-sm text-gray-500">At Cost</div><div className="text-xl font-bold">{currency}{n(data.inventory.costValue).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">At Retail</div><div className="text-xl font-bold">{currency}{n(data.inventory.retailValue).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Potential Profit</div><div className="text-xl font-bold text-green-600">{currency}{n(data.inventory.potentialProfit).toFixed(2)}</div></div>
          </div>

          {/* By Category */}
          <h3 className="text-lg font-bold mb-2">Revenue by Category</h3>
          <table className="w-full text-sm bg-white rounded-lg shadow-sm mb-6">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left p-3">Category</th>
                <th className="text-right p-3">Revenue</th>
                <th className="text-right p-3">Cost</th>
                <th className="text-right p-3">Profit</th>
                <th className="text-right p-3">Margin</th>
              </tr>
            </thead>
            <tbody>
              {data.categoryBreakdown?.map((c: any) => (
                <tr key={c.name} className="border-t">
                  <td className="p-3 font-medium">{c.name}</td>
                  <td className="p-3 text-right">{currency}{n(c.revenue).toFixed(2)}</td>
                  <td className="p-3 text-right text-gray-500">{currency}{n(c.cost).toFixed(2)}</td>
                  <td className="p-3 text-right text-green-600">{currency}{n(c.profit).toFixed(2)}</td>
                  <td className="p-3 text-right">{n(c.revenue) > 0 ? ((n(c.profit) / n(c.revenue)) * 100).toFixed(1) : 0}%</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* By Payment Method */}
          <h3 className="text-lg font-bold mb-2">By Payment Method</h3>
          <div className="grid grid-cols-4 gap-4">
            {Object.entries(data.paymentBreakdown || {}).map(([method, info]: [string, any]) => (
              <div key={method} className="card">
                <div className="text-sm text-gray-500">{method}</div>
                <div className="text-xl font-bold">{currency}{n(info.total).toFixed(2)}</div>
                <div className="text-xs text-gray-400">{info.count} transactions</div>
              </div>
            ))}
          </div>
        </div>

      ) : tab === 'by-product' && data.products ? (
        /* ==================== FINANCIAL BY PRODUCT ==================== */
        <div>
          <div className="grid grid-cols-4 gap-4 mb-4">
            <div className="card"><div className="text-sm text-gray-500">Total Revenue</div><div className="text-2xl font-bold">{currency}{n(data.totals.totalRevenue).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Cost of Goods</div><div className="text-2xl font-bold text-red-600">{currency}{n(data.totals.totalCostOfGoods).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Total Profit</div><div className="text-2xl font-bold text-green-600">{currency}{n(data.totals.totalProfit).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Overall Margin</div><div className="text-2xl font-bold text-blue-600">{n(data.totals.overallMargin).toFixed(1)}%</div></div>
          </div>
          <table className="w-full text-sm bg-white rounded-lg shadow-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left p-3">Product</th>
                <th className="text-left p-3">Category</th>
                <th className="text-right p-3">Buy Price</th>
                <th className="text-right p-3">Markup%</th>
                <th className="text-right p-3">Sell Price</th>
                <th className="text-right p-3">Qty Sold</th>
                <th className="text-right p-3">Revenue</th>
                <th className="text-right p-3">Cost</th>
                <th className="text-right p-3">Profit</th>
                <th className="text-right p-3">Margin</th>
              </tr>
            </thead>
            <tbody>
              {data.products.map((p: any) => (
                <tr key={p.productId} className="border-t">
                  <td className="p-3 font-medium">{p.name}</td>
                  <td className="p-3 text-gray-500">{p.category}</td>
                  <td className="p-3 text-right text-gray-500">{currency}{n(p.buyingPrice).toFixed(2)}</td>
                  <td className="p-3 text-right">{n(p.markupPercent).toFixed(0)}%</td>
                  <td className="p-3 text-right">{currency}{n(p.sellPrice).toFixed(2)}</td>
                  <td className="p-3 text-right">{p.qtySold}</td>
                  <td className="p-3 text-right">{currency}{n(p.revenue).toFixed(2)}</td>
                  <td className="p-3 text-right text-gray-500">{currency}{n(p.costOfGoods).toFixed(2)}</td>
                  <td className="p-3 text-right text-green-600">{currency}{n(p.profit).toFixed(2)}</td>
                  <td className="p-3 text-right">{n(p.marginPercent).toFixed(1)}%</td>
                </tr>
              ))}
              {data.products.length === 0 && <tr><td colSpan={10} className="text-center py-4 text-gray-400">No sales data</td></tr>}
            </tbody>
          </table>
        </div>

      ) : tab === 'by-category' && Array.isArray(data) ? (
        /* ==================== SALES BY CATEGORY ==================== */
        <table className="w-full text-sm bg-white rounded-lg shadow-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="text-left p-3">Category</th>
              <th className="text-right p-3">Qty Sold</th>
              <th className="text-right p-3">Revenue</th>
              <th className="text-right p-3">Cost of Goods</th>
              <th className="text-right p-3">Profit</th>
              <th className="text-right p-3">Margin</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r: any) => (
              <tr key={r.name} className="border-t">
                <td className="p-3 font-medium">{r.name}</td>
                <td className="p-3 text-right">{r.qtySold}</td>
                <td className="p-3 text-right">{currency}{n(r.revenue).toFixed(2)}</td>
                <td className="p-3 text-right text-gray-500">{currency}{n(r.costOfGoods).toFixed(2)}</td>
                <td className="p-3 text-right text-green-600">{currency}{n(r.profit).toFixed(2)}</td>
                <td className="p-3 text-right">{n(r.revenue) > 0 ? ((n(r.profit) / n(r.revenue)) * 100).toFixed(1) : 0}%</td>
              </tr>
            ))}
            {data.length === 0 && <tr><td colSpan={6} className="text-center py-4 text-gray-400">No sales data</td></tr>}
          </tbody>
        </table>

      ) : tab === 'expiry' && data.expired ? (
        /* ==================== EXPIRY REPORT ==================== */
        <div>
          <div className="grid grid-cols-3 gap-4 mb-4">
            <div className="card border-l-4 border-red-500">
              <div className="text-sm text-gray-500">Already Expired</div>
              <div className="text-2xl font-bold text-red-600">{data.expired.count} batches</div>
              <div className="text-sm text-red-400">Value at cost: {currency}{n(data.expired.totalCostValue).toFixed(2)}</div>
            </div>
            <div className="card border-l-4 border-yellow-500">
              <div className="text-sm text-gray-500">Expiring Within {alertDays} Days</div>
              <div className="text-2xl font-bold text-yellow-600">{data.expiringSoon.count} batches</div>
              <div className="text-sm text-yellow-500">Value at cost: {currency}{n(data.expiringSoon.totalCostValue).toFixed(2)}</div>
            </div>
            <div className="card border-l-4 border-gray-300">
              <div className="text-sm text-gray-500">Total At-Risk Value</div>
              <div className="text-2xl font-bold">{currency}{(n(data.expired.totalCostValue) + n(data.expiringSoon.totalCostValue)).toFixed(2)}</div>
            </div>
          </div>

          {data.expired.items.length > 0 && (
            <>
              <h3 className="text-lg font-bold text-red-600 mb-2">Expired Items</h3>
              <table className="w-full text-sm bg-white rounded-lg shadow-sm mb-6">
                <thead className="bg-red-50"><tr>
                  <th className="text-left p-3">Product</th><th className="text-left p-3">Batch</th>
                  <th className="text-left p-3">Expired On</th><th className="text-right p-3">Qty</th>
                  <th className="text-right p-3">Cost Value</th>
                </tr></thead>
                <tbody>
                  {data.expired.items.map((b: any) => (
                    <tr key={b.id} className="border-t">
                      <td className="p-3 font-medium">{b.productName}</td>
                      <td className="p-3">{b.batchNo}</td>
                      <td className="p-3 text-red-600">{new Date(b.expiryDate).toLocaleDateString()}</td>
                      <td className="p-3 text-right">{b.qtyOnHand}</td>
                      <td className="p-3 text-right">{currency}{n(b.costValue).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {data.expiringSoon.items.length > 0 && (
            <>
              <h3 className="text-lg font-bold text-yellow-600 mb-2">Expiring Soon</h3>
              <table className="w-full text-sm bg-white rounded-lg shadow-sm">
                <thead className="bg-yellow-50"><tr>
                  <th className="text-left p-3">Product</th><th className="text-left p-3">Batch</th>
                  <th className="text-left p-3">Expiry Date</th><th className="text-right p-3">Days Left</th>
                  <th className="text-right p-3">Qty</th><th className="text-right p-3">Cost Value</th>
                </tr></thead>
                <tbody>
                  {data.expiringSoon.items.map((b: any) => (
                    <tr key={b.id} className="border-t">
                      <td className="p-3 font-medium">{b.productName}</td>
                      <td className="p-3">{b.batchNo}</td>
                      <td className="p-3">{new Date(b.expiryDate).toLocaleDateString()}</td>
                      <td className={`p-3 text-right font-bold ${b.daysUntilExpiry <= 30 ? 'text-red-600' : b.daysUntilExpiry <= 90 ? 'text-yellow-600' : ''}`}>{b.daysUntilExpiry}</td>
                      <td className="p-3 text-right">{b.qtyOnHand}</td>
                      <td className="p-3 text-right">{currency}{n(b.costValue).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>

      ) : tab === 'stocktake' && data.products?.length === 0 && data.message ? (
        <div className="flex flex-col items-center justify-center py-16 text-gray-400">
          <div className="text-4xl mb-3">📦</div>
          <div className="text-sm">{data.message}</div>
        </div>
      ) : tab === 'stocktake' && data.products ? (
        /* ==================== STOCK TAKE FLOW REPORT ==================== */
        <div>
          <div className="text-sm text-gray-500 mb-2">Period: {new Date(data.period.from).toLocaleDateString()} — {new Date(data.period.to).toLocaleDateString()}</div>
          <div className="grid grid-cols-4 gap-4 mb-4">
            <div className="card"><div className="text-sm text-gray-500">Total Revenue</div><div className="text-2xl font-bold">{currency}{n(data.totals.totalRevenue).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Cost of Goods</div><div className="text-2xl font-bold text-red-600">{currency}{n(data.totals.totalCostOfGoods).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Profit</div><div className="text-2xl font-bold text-green-600">{currency}{n(data.totals.totalProfit).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Units Received / Sold</div><div className="text-2xl font-bold">{data.totals.totalReceived} / {data.totals.totalSold}</div></div>
          </div>
          <table className="w-full text-sm bg-white rounded-lg shadow-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left p-3">Product</th>
                <th className="text-right p-3">Received</th>
                <th className="text-right p-3">Sold</th>
                <th className="text-right p-3">Adjusted</th>
                <th className="text-right p-3">Revenue</th>
                <th className="text-right p-3">Cost</th>
                <th className="text-right p-3">Profit</th>
              </tr>
            </thead>
            <tbody>
              {data.products.map((p: any) => (
                <tr key={p.productId} className="border-t">
                  <td className="p-3 font-medium">{p.name}</td>
                  <td className="p-3 text-right text-blue-600">{p.received > 0 ? `+${p.received}` : '-'}</td>
                  <td className="p-3 text-right text-orange-600">{p.sold > 0 ? p.sold : '-'}</td>
                  <td className={`p-3 text-right ${p.adjusted !== 0 ? 'text-red-600 font-bold' : ''}`}>{p.adjusted !== 0 ? p.adjusted : '-'}</td>
                  <td className="p-3 text-right">{currency}{n(p.revenue).toFixed(2)}</td>
                  <td className="p-3 text-right text-gray-500">{currency}{n(p.costOfGoods).toFixed(2)}</td>
                  <td className="p-3 text-right text-green-600">{currency}{n(p.profit).toFixed(2)}</td>
                </tr>
              ))}
              {data.products.length === 0 && <tr><td colSpan={7} className="text-center py-4 text-gray-400">No data for this period</td></tr>}
            </tbody>
          </table>
        </div>

      ) : tab === 'sales' && data.totals ? (
        /* ==================== SALES SUMMARY ==================== */
        <div>
          <div className="grid grid-cols-4 gap-4 mb-4">
            <div className="card"><div className="text-sm text-gray-500">Revenue</div><div className="text-2xl font-bold">{currency}{n(data.totals.totalRevenue).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Transactions</div><div className="text-2xl font-bold">{data.totals.totalTransactions}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Gross Profit</div><div className="text-2xl font-bold text-green-600">{currency}{n(data.totals.totalProfit).toFixed(2)}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Avg Transaction</div><div className="text-2xl font-bold">{currency}{n(data.totals.averageTransaction).toFixed(2)}</div></div>
          </div>
          <table className="w-full text-sm bg-white rounded-lg shadow-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left p-3">Period</th>
                <th className="text-right p-3">Transactions</th>
                <th className="text-right p-3">Revenue</th>
                <th className="text-right p-3">Tax</th>
                <th className="text-right p-3">Profit</th>
              </tr>
            </thead>
            <tbody>
              {data.summary?.map((row: any) => (
                <tr key={row.period} className="border-t">
                  <td className="p-3">{row.period}</td>
                  <td className="p-3 text-right">{row.transactions}</td>
                  <td className="p-3 text-right">{currency}{n(row.revenue).toFixed(2)}</td>
                  <td className="p-3 text-right">{currency}{n(row.tax).toFixed(2)}</td>
                  <td className="p-3 text-right text-green-600">{currency}{n(row.profit).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      ) : tab === 'top' && Array.isArray(data) ? (
        <table className="w-full text-sm bg-white rounded-lg shadow-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="text-left p-3">#</th>
              <th className="text-left p-3">Product</th>
              <th className="text-right p-3">Qty Sold</th>
              <th className="text-right p-3">Revenue</th>
              <th className="text-right p-3">Profit</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r: any, i: number) => (
              <tr key={r.productId} className="border-t">
                <td className="p-3">{i + 1}</td>
                <td className="p-3 font-medium">{r.name}</td>
                <td className="p-3 text-right">{r.qtySold}</td>
                <td className="p-3 text-right">{currency}{n(r.revenue).toFixed(2)}</td>
                <td className="p-3 text-right text-green-600">{currency}{n(r.profit).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

      ) : tab === 'slow' && Array.isArray(data) ? (
        <table className="w-full text-sm bg-white rounded-lg shadow-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="text-left p-3">Product</th>
              <th className="text-right p-3">Stock</th>
              <th className="text-right p-3">Dead Stock Value</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r: any) => (
              <tr key={r.productId} className="border-t">
                <td className="p-3 font-medium">{r.name}</td>
                <td className="p-3 text-right">{r.totalStock}</td>
                <td className="p-3 text-right text-red-600">{currency}{n(r.stockValue).toFixed(2)}</td>
              </tr>
            ))}
            {data.length === 0 && <tr><td colSpan={3} className="text-center py-4 text-gray-400">No dormant products</td></tr>}
          </tbody>
        </table>

      ) : tab === 'zreport' && data.date ? (
        <div className="card max-w-lg">
          <h2 className="text-xl font-bold mb-3">Z Report — {data.date}</h2>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span>Transactions</span><span className="font-bold">{data.transactionCount}</span></div>
            <div className="flex justify-between"><span>Total Sales</span><span className="font-bold">{currency}{n(data.totalSales).toFixed(2)}</span></div>
            <div className="flex justify-between"><span>Total Tax</span><span>{currency}{n(data.totalTax).toFixed(2)}</span></div>
            <div className="flex justify-between"><span>Total Discount</span><span>{currency}{n(data.totalDiscount).toFixed(2)}</span></div>
            <div className="flex justify-between"><span>Average Transaction</span><span>{currency}{n(data.averageTransaction).toFixed(2)}</span></div>

            <h3 className="font-bold mt-4">By Payment Method</h3>
            {Object.entries(data.byPaymentMethod || {}).map(([method, info]: [string, any]) => (
              <div key={method} className="flex justify-between">
                <span>{method}</span>
                <span>{info.count} txns | {currency}{n(info.total).toFixed(2)}</span>
              </div>
            ))}

            <h3 className="font-bold mt-4">By Cashier</h3>
            {(data.byCashier || []).map((c: any) => (
              <div key={c.name} className="flex justify-between">
                <span>{c.name}</span>
                <span>{c.count} txns | {currency}{n(c.total).toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>

      ) : tab === 'dispense' && data.stats ? (
        <div>
          <div className="grid grid-cols-4 gap-4 mb-4">
            <div className="card"><div className="text-sm text-gray-500">Total Orders</div><div className="text-2xl font-bold">{data.stats.total}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Completed</div><div className="text-2xl font-bold text-green-600">{data.stats.completed}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Pending</div><div className="text-2xl font-bold text-yellow-600">{data.stats.pending}</div></div>
            <div className="card"><div className="text-sm text-gray-500">Restricted Items Sold</div><div className="text-2xl font-bold text-red-600">{data.stats.restrictedProductsSold}</div></div>
          </div>
        </div>

      ) : tab === 'audit' && data.data ? (
        <div className="bg-white rounded-lg shadow-sm overflow-auto max-h-[70vh]">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 sticky top-0">
              <tr>
                <th className="text-left p-3">Time</th>
                <th className="text-left p-3">User</th>
                <th className="text-left p-3">Action</th>
                <th className="text-left p-3">Entity</th>
                <th className="text-left p-3">Details</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((log: any) => (
                <tr key={log.id} className="border-t">
                  <td className="p-3 text-xs">{new Date(log.createdAt).toLocaleString()}</td>
                  <td className="p-3">{log.user?.fullName || 'System'}</td>
                  <td className="p-3"><span className="badge-blue">{log.action}</span></td>
                  <td className="p-3">{log.entity}</td>
                  <td className="p-3 text-xs text-gray-500 max-w-xs truncate">{log.metadata || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      ) : (
        <div className="text-center py-8 text-gray-400">No data available</div>
      )}
    </div>
  );
}
