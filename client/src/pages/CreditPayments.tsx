import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { Sale, ReceiptData } from '../types';
import { n } from '../utils/num';
import ReceiptModal from '../components/ReceiptModal';

export default function CreditPayments() {
  const { config, user } = useAuthStore();
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [confirmMethod, setConfirmMethod] = useState<Record<string, string>>({});
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const currency = config?.currency.symbol || '$';
  const canConfirm = user?.role === 'ADMIN' || user?.role === 'MANAGER' || user?.role === 'OTC_CASHIER';

  const fetchPending = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/sales/credit-pending');
      setSales(data);
    } catch {
      toast.error('Failed to load pending credits');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchPending(); }, []);

  const handleConfirm = async (sale: Sale) => {
    const method = confirmMethod[sale.id] || 'CASH';
    setConfirming(sale.id);
    try {
      const { data } = await api.post(`/sales/${sale.id}/confirm-credit`, { paymentMethod: method });
      toast.success(`Payment confirmed for ${sale.saleNumber}`);
      setSales((prev) => prev.filter((s) => s.id !== sale.id));
      // Show receipt if returned, with the actual method used
      if (data.receipt) {
        setReceipt(data.receipt);
      } else {
        // Build a minimal receipt from the sale data so drawer/print still works
        setReceipt({
          storeName: config?.receipt?.storeName || 'FCP Pharmacy',
          storeAddress: config?.receipt?.storeAddress || '',
          storePhone: config?.receipt?.storePhone || '',
          branchName: user?.branchName || '',
          saleNumber: sale.saleNumber,
          date: new Date().toISOString(),
          cashierName: user?.fullName || '',
          items: (sale.items || []).map((i) => ({
            name: i.product?.name || '',
            qty: i.qty,
            price: n(i.sellPrice),
            discount: n(i.discount),
            total: n(i.lineTotal),
          })),
          subtotal: n(sale.total),
          taxAmount: n(sale.taxAmount),
          discountTotal: n(sale.discountTotal),
          total: n(sale.total),
          paymentMethod: method,
          paymentStatus: 'CONFIRMED',
          footer: config?.receipt?.footer || 'Thank you!',
          currency,
        });
      }
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to confirm payment');
    } finally {
      setConfirming(null);
    }
  };

  const totalPending = sales.reduce((sum, s) => sum + n(s.total), 0);

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Credit Payments</h1>
          {sales.length > 0 && (
            <p className="text-sm text-orange-600 mt-0.5">
              {sales.length} pending — {currency}{totalPending.toFixed(2)} outstanding
            </p>
          )}
        </div>
        <button onClick={fetchPending} className="btn-secondary text-sm">
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="text-center py-16 text-gray-400">Loading...</div>
      ) : sales.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400">
          <div className="text-5xl mb-3">✓</div>
          <div className="text-lg font-medium">All clear</div>
          <div className="text-sm mt-1">No pending credit payments</div>
        </div>
      ) : (
        <div className="space-y-4">
          {sales.map((sale) => (
            <div key={sale.id} className="bg-white rounded-xl border shadow-sm overflow-hidden">
              {/* Header */}
              <div className="p-4 bg-orange-50 flex justify-between items-start">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold font-mono">{sale.saleNumber}</span>
                    <span className="text-xs bg-orange-200 text-orange-800 px-2 py-0.5 rounded-full font-semibold">
                      CREDIT PENDING
                    </span>
                  </div>
                  <div className="text-xs text-gray-500 mt-1">
                    {new Date(sale.createdAt).toLocaleString()} &nbsp;·&nbsp; Cashier: {sale.cashier?.fullName}
                  </div>
                  {sale.customerName && (
                    <div className="text-sm font-semibold text-gray-800 mt-1">
                      Customer: {sale.customerName}
                    </div>
                  )}
                </div>
                <div className="text-2xl font-bold text-right">
                  {currency}{n(sale.total).toFixed(2)}
                </div>
              </div>

              {/* Items */}
              <div className="px-4 py-3 border-b">
                <table className="w-full text-sm">
                  <tbody>
                    {(sale.items || []).map((item) => (
                      <tr key={item.id} className="border-t first:border-t-0">
                        <td className="py-1">{item.product?.name}</td>
                        <td className="py-1 text-center text-gray-500 w-12">×{item.qty}</td>
                        <td className="py-1 text-right font-medium">{currency}{n(item.lineTotal).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Confirm action */}
              {canConfirm ? (
                <div className="px-4 py-3 bg-gray-50 flex items-center gap-3">
                  <span className="text-sm font-medium text-gray-600">Payment received via:</span>
                  <select
                    value={confirmMethod[sale.id] || 'CASH'}
                    onChange={(e) => setConfirmMethod((prev) => ({ ...prev, [sale.id]: e.target.value }))}
                    className="text-sm border rounded-lg px-3 py-1.5 bg-white"
                  >
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                    <option value="MOBILE">Mobile Money</option>
                  </select>
                  <button
                    onClick={() => handleConfirm(sale)}
                    disabled={confirming === sale.id}
                    className="ml-auto btn-primary text-sm disabled:opacity-50"
                  >
                    {confirming === sale.id ? 'Processing...' : 'Confirm & Print Receipt'}
                  </button>
                </div>
              ) : (
                <div className="px-4 py-3 bg-gray-50 text-xs text-gray-500 italic">
                  Manager or Admin required to confirm payment
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {receipt && (
        <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
      )}
    </div>
  );
}
