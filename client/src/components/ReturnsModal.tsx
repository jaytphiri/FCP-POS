import { useState } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { Sale, SaleItem } from '../types';
import { n } from '../utils/num';

interface Props {
  onClose: () => void;
}

interface ReturnSelection {
  saleItemId: string;
  qty: number;
  selected: boolean;
}

export default function ReturnsModal({ onClose }: Props) {
  const { config } = useAuthStore();
  const [receiptNumber, setReceiptNumber] = useState('');
  const [sale, setSale] = useState<Sale | null>(null);
  const [selections, setSelections] = useState<ReturnSelection[]>([]);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState(false);

  const currency = config?.currency.symbol || '$';

  const handleLookup = async () => {
    if (!receiptNumber.trim()) return toast.error('Enter a receipt number');
    setLoading(true);
    try {
      const { data } = await api.get(`/sales/by-number/${receiptNumber.trim().toUpperCase()}`);
      if (data.status === 'VOIDED') {
        toast.error('This sale has been voided and cannot be returned');
        return;
      }
      setSale(data);
      setSelections(
        data.items.map((item: SaleItem) => ({
          saleItemId: item.id,
          qty: item.qtyReturnable ?? item.qty,
          selected: (item.qtyReturnable ?? item.qty) > 0,
        }))
      );
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Receipt not found');
      setSale(null);
    } finally {
      setLoading(false);
    }
  };

  const toggleItem = (saleItemId: string) => {
    setSelections((prev) =>
      prev.map((s) => (s.saleItemId === saleItemId ? { ...s, selected: !s.selected } : s))
    );
  };

  const updateQty = (saleItemId: string, qty: number) => {
    setSelections((prev) =>
      prev.map((s) => (s.saleItemId === saleItemId ? { ...s, qty } : s))
    );
  };

  const handleReturn = async () => {
    if (!sale) return;
    if (!reason.trim()) return toast.error('Return reason is required');

    const itemsToReturn = selections.filter((s) => s.selected && s.qty > 0);
    if (itemsToReturn.length === 0) return toast.error('Select at least one item to return');

    setProcessing(true);
    try {
      const { data } = await api.post(`/sales/${sale.id}/return`, {
        reason: reason.trim(),
        items: itemsToReturn.map((s) => ({ saleItemId: s.saleItemId, qty: s.qty })),
      });

      toast.success(`Return ${data.saleReturn.returnNumber} processed — ${currency}${n(data.saleReturn.totalRefunded).toFixed(2)} refunded`);
      onClose();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Return failed');
    } finally {
      setProcessing(false);
    }
  };

  const selectedItems = selections.filter((s) => s.selected && s.qty > 0);
  const totalRefund = selectedItems.reduce((sum, sel) => {
    const item = sale?.items.find((i) => i.id === sel.saleItemId);
    if (!item) return sum;
    return sum + (n(item.lineTotal) / item.qty) * sel.qty;
  }, 0);

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="p-4 border-b flex justify-between items-center">
          <h2 className="text-xl font-bold">Process Return</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-2xl">×</button>
        </div>

        <div className="flex-1 overflow-auto p-4 space-y-4">
          {/* Receipt Lookup */}
          <div>
            <label className="block text-sm font-medium mb-1">Receipt / Sale Number</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLookup()}
                placeholder="e.g. SAL-20260223-0001"
                className="input flex-1 font-mono"
                autoFocus
              />
              <button
                onClick={handleLookup}
                disabled={loading}
                className="btn-primary px-4"
              >
                {loading ? '...' : 'Look Up'}
              </button>
            </div>
          </div>

          {/* Sale Details */}
          {sale && (
            <>
              <div className="p-3 bg-gray-50 rounded-lg text-sm space-y-1">
                <div className="flex justify-between">
                  <span className="font-medium">{sale.saleNumber}</span>
                  <span className={`text-xs px-2 py-0.5 rounded font-medium ${
                    sale.status === 'COMPLETED' ? 'bg-green-100 text-green-700' :
                    sale.status === 'PARTIALLY_RETURNED' ? 'bg-yellow-100 text-yellow-700' :
                    'bg-gray-100 text-gray-600'
                  }`}>
                    {sale.status.replace('_', ' ')}
                  </span>
                </div>
                <div className="text-gray-500">
                  Date: {new Date(sale.createdAt).toLocaleString()} | Cashier: {sale.cashier?.fullName}
                </div>
                {sale.customerName && <div className="text-gray-500">Customer: {sale.customerName}</div>}
                <div className="font-bold">Total Paid: {currency}{n(sale.total).toFixed(2)}</div>
              </div>

              {/* Items Selection */}
              <div>
                <h3 className="font-medium text-sm mb-2">Select Items to Return</h3>
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-xs text-gray-500">
                      <tr>
                        <th className="p-2 text-left w-8"></th>
                        <th className="p-2 text-left">Item</th>
                        <th className="p-2 text-center">Sold</th>
                        <th className="p-2 text-center">Already Returned</th>
                        <th className="p-2 text-center">Return Qty</th>
                        <th className="p-2 text-right">Refund</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sale.items.map((item) => {
                        const sel = selections.find((s) => s.saleItemId === item.id);
                        const returnable = item.qtyReturnable ?? item.qty;
                        const alreadyReturned = item.qtyReturned ?? 0;
                        const isDisabled = returnable <= 0;
                        const refund = sel?.selected && sel.qty > 0
                          ? (n(item.lineTotal) / item.qty) * sel.qty
                          : 0;

                        return (
                          <tr key={item.id} className={`border-t ${isDisabled ? 'opacity-50' : ''}`}>
                            <td className="p-2">
                              <input
                                type="checkbox"
                                checked={sel?.selected || false}
                                onChange={() => !isDisabled && toggleItem(item.id)}
                                disabled={isDisabled}
                                className="w-4 h-4"
                              />
                            </td>
                            <td className="p-2 font-medium">{item.product.name}</td>
                            <td className="p-2 text-center">{item.qty}</td>
                            <td className="p-2 text-center text-orange-600">
                              {alreadyReturned > 0 ? alreadyReturned : '—'}
                            </td>
                            <td className="p-2 text-center">
                              {sel?.selected && !isDisabled ? (
                                <input
                                  type="number"
                                  value={sel.qty}
                                  onChange={(e) => updateQty(item.id, Math.min(returnable, Math.max(1, parseInt(e.target.value) || 1)))}
                                  className="w-16 border rounded px-2 py-0.5 text-center text-sm"
                                  min={1}
                                  max={returnable}
                                />
                              ) : (
                                <span className="text-gray-400">{isDisabled ? 'None left' : '—'}</span>
                              )}
                            </td>
                            <td className="p-2 text-right text-sm">
                              {refund > 0 ? (
                                <span className="text-green-700 font-medium">{currency}{refund.toFixed(2)}</span>
                              ) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Reason */}
              <div>
                <label className="block text-sm font-medium mb-1">Return Reason *</label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Damaged item, Wrong product, Customer changed mind..."
                  className="input"
                />
              </div>

              {/* Summary */}
              {selectedItems.length > 0 && (
                <div className="p-3 bg-green-50 rounded-lg border border-green-200">
                  <div className="flex justify-between text-sm">
                    <span>{selectedItems.length} item(s) to return</span>
                    <span className="font-bold text-green-700">
                      Refund: {currency}{totalRefund.toFixed(2)}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t flex gap-2 justify-end">
          <button onClick={onClose} className="btn-secondary">Cancel</button>
          {sale && (
            <button
              onClick={handleReturn}
              disabled={processing || selectedItems.length === 0 || !reason.trim()}
              className="btn-primary"
            >
              {processing ? 'Processing...' : `Process Return${totalRefund > 0 ? ` (${currency}${totalRefund.toFixed(2)})` : ''}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
