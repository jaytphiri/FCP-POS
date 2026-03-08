import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { Sale } from '../types';
import { n } from '../utils/num';

interface Props {
  onClose: () => void;
}

export default function CreditPendingModal({ onClose }: Props) {
  const { config, user } = useAuthStore();
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [confirmMethod, setConfirmMethod] = useState<Record<string, string>>({});

  const currency = config?.currency.symbol || '$';
  const canConfirm = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const fetchPending = async () => {
    try {
      const { data } = await api.get('/sales/credit-pending');
      setSales(data);
    } catch {
      toast.error('Failed to load pending credits');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPending();
  }, []);

  const handleConfirm = async (saleId: string, saleNumber: string) => {
    const method = confirmMethod[saleId] || 'CASH';
    setConfirming(saleId);
    try {
      await api.post(`/sales/${saleId}/confirm-credit`, { paymentMethod: method });
      toast.success(`Payment confirmed for ${saleNumber}`);
      setSales((prev) => prev.filter((s) => s.id !== saleId));
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to confirm payment');
    } finally {
      setConfirming(null);
    }
  };

  const totalPending = sales.reduce((sum, s) => sum + n(s.total), 0);

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="p-4 border-b flex justify-between items-center">
          <div>
            <h2 className="text-xl font-bold">Pending Credit Sales</h2>
            {sales.length > 0 && (
              <p className="text-sm text-orange-600">
                {sales.length} pending — {currency}{totalPending.toFixed(2)} outstanding
              </p>
            )}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-2xl">×</button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-4">
          {loading ? (
            <div className="text-center py-8 text-gray-400">Loading...</div>
          ) : sales.length === 0 ? (
            <div className="text-center py-8 text-gray-400">
              <div className="text-4xl mb-2">✓</div>
              <div>No pending credit sales</div>
            </div>
          ) : (
            <div className="space-y-3">
              {sales.map((sale) => (
                <div key={sale.id} className="border rounded-lg overflow-hidden">
                  <div className="p-3 bg-orange-50 flex justify-between items-start">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm font-mono">{sale.saleNumber}</span>
                        <span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded font-medium">
                          CREDIT PENDING
                        </span>
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        {new Date(sale.createdAt).toLocaleString()} | By: {sale.cashier?.fullName}
                      </div>
                      {sale.customerName && (
                        <div className="text-sm font-medium text-gray-700 mt-0.5">
                          Customer: {sale.customerName}
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="text-xl font-bold">{currency}{n(sale.total).toFixed(2)}</div>
                    </div>
                  </div>

                  {/* Items summary */}
                  <div className="px-3 py-2 bg-white">
                    <div className="text-xs text-gray-500 space-y-0.5">
                      {sale.items?.slice(0, 3).map((item) => (
                        <div key={item.id} className="flex justify-between">
                          <span>{item.product.name} × {item.qty}</span>
                          <span>{currency}{n(item.lineTotal).toFixed(2)}</span>
                        </div>
                      ))}
                      {(sale.items?.length || 0) > 3 && (
                        <div className="text-gray-400">+{sale.items.length - 3} more items</div>
                      )}
                    </div>
                  </div>

                  {/* Confirm payment */}
                  {canConfirm && (
                    <div className="px-3 py-2 bg-gray-50 border-t flex items-center gap-2">
                      <span className="text-xs text-gray-600 font-medium">Confirm payment via:</span>
                      <select
                        value={confirmMethod[sale.id] || 'CASH'}
                        onChange={(e) => setConfirmMethod((prev) => ({ ...prev, [sale.id]: e.target.value }))}
                        className="text-sm border rounded px-2 py-1"
                      >
                        <option value="CASH">Cash</option>
                        <option value="CARD">Card</option>
                        <option value="MOBILE">Mobile Money</option>
                      </select>
                      <button
                        onClick={() => handleConfirm(sale.id, sale.saleNumber)}
                        disabled={confirming === sale.id}
                        className="ml-auto text-sm bg-green-600 hover:bg-green-700 text-white px-3 py-1 rounded-lg font-medium disabled:opacity-50"
                      >
                        {confirming === sale.id ? 'Confirming...' : 'Confirm Paid'}
                      </button>
                    </div>
                  )}
                  {!canConfirm && (
                    <div className="px-3 py-2 bg-gray-50 border-t">
                      <p className="text-xs text-gray-500 italic">Manager or Admin required to confirm payment</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 border-t">
          <button onClick={onClose} className="btn-secondary w-full">Close</button>
        </div>
      </div>
    </div>
  );
}
