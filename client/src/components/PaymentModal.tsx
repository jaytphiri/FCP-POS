import { useState } from 'react';

interface Props {
  total: number;
  currency: string;
  onConfirm: (method: string, details?: any) => void;
  onClose: () => void;
  loading: boolean;
  customerName?: string;
}

export default function PaymentModal({ total, currency, onConfirm, onClose, loading, customerName }: Props) {
  const [method, setMethod] = useState('CASH');
  const [cashReceived, setCashReceived] = useState('');
  const [splitCash, setSplitCash] = useState('');
  const [splitCard, setSplitCard] = useState('');
  const [splitMobile, setSplitMobile] = useState('');
  const [creditCustomer, setCreditCustomer] = useState(customerName || '');

  const change = method === 'CASH' ? (parseFloat(cashReceived) || 0) - total : 0;

  const handlePay = () => {
    if (method === 'SPLIT') {
      const details = {
        cash: parseFloat(splitCash) || 0,
        card: parseFloat(splitCard) || 0,
        mobile: parseFloat(splitMobile) || 0,
      };
      const splitTotal = details.cash + details.card + details.mobile;
      if (splitTotal < total - 0.01) {
        return alert('Split payment total is less than the amount due');
      }
      onConfirm('SPLIT', details);
    } else if (method === 'CREDIT') {
      if (!creditCustomer.trim()) {
        return alert('Customer name is required for credit sales');
      }
      onConfirm('CREDIT', { creditCustomerName: creditCustomer.trim() });
    } else {
      if (method === 'CASH' && (parseFloat(cashReceived) || 0) < total) {
        return alert('Insufficient cash received');
      }
      onConfirm(method);
    }
  };

  const quickCash = [total, Math.ceil(total / 100) * 100, Math.ceil(total / 500) * 500, Math.ceil(total / 1000) * 1000];
  const uniqueQuick = [...new Set(quickCash)].slice(0, 4);

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold">Payment</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-2xl">×</button>
        </div>

        <div className="text-center mb-6">
          <div className="text-sm text-gray-500">Amount Due</div>
          <div className="text-4xl font-bold text-pharmacy">{currency}{total.toFixed(2)}</div>
        </div>

        {/* Payment Method Tabs */}
        <div className="grid grid-cols-5 gap-2 mb-4">
          {(['CASH', 'CARD', 'MOBILE', 'SPLIT', 'CREDIT'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMethod(m)}
              className={`py-3 rounded-lg font-medium text-sm transition-colors ${
                method === m
                  ? m === 'CREDIT'
                    ? 'bg-orange-500 text-white'
                    : 'bg-pharmacy text-white'
                  : 'bg-gray-100 hover:bg-gray-200'
              }`}
            >
              {m === 'CREDIT' ? 'CREDIT' : m}
            </button>
          ))}
        </div>

        {/* Cash */}
        {method === 'CASH' && (
          <div className="space-y-3">
            <input
              type="number"
              value={cashReceived}
              onChange={(e) => setCashReceived(e.target.value)}
              placeholder="Cash received"
              className="input text-2xl text-center"
              autoFocus
            />
            <div className="grid grid-cols-4 gap-2">
              {uniqueQuick.map((amt) => (
                <button
                  key={amt}
                  onClick={() => setCashReceived(String(amt))}
                  className="py-2 bg-gray-100 hover:bg-gray-200 rounded-lg text-sm font-medium"
                >
                  {currency}{amt.toFixed(0)}
                </button>
              ))}
            </div>
            {change > 0 && (
              <div className="text-center p-3 bg-green-50 rounded-lg">
                <div className="text-sm text-green-600">Change</div>
                <div className="text-2xl font-bold text-green-700">{currency}{change.toFixed(2)}</div>
              </div>
            )}
          </div>
        )}

        {/* Card / Mobile — no extra fields needed */}
        {(method === 'CARD' || method === 'MOBILE') && (
          <div className="py-6 text-center text-gray-500">
            <div className="text-lg font-medium">
              {method === 'CARD' ? 'Card' : 'Mobile Money'} Payment
            </div>
            <div className="text-sm mt-1">Process payment of {currency}{total.toFixed(2)} then confirm below</div>
          </div>
        )}

        {/* Split */}
        {method === 'SPLIT' && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <label className="w-16 text-sm">Cash</label>
              <input type="number" value={splitCash} onChange={(e) => setSplitCash(e.target.value)} className="input" placeholder="0.00" />
            </div>
            <div className="flex items-center gap-2">
              <label className="w-16 text-sm">Card</label>
              <input type="number" value={splitCard} onChange={(e) => setSplitCard(e.target.value)} className="input" placeholder="0.00" />
            </div>
            <div className="flex items-center gap-2">
              <label className="w-16 text-sm">Mobile</label>
              <input type="number" value={splitMobile} onChange={(e) => setSplitMobile(e.target.value)} className="input" placeholder="0.00" />
            </div>
            <div className="text-sm text-gray-500 text-right">
              Split total: {currency}{((parseFloat(splitCash)||0) + (parseFloat(splitCard)||0) + (parseFloat(splitMobile)||0)).toFixed(2)}
            </div>
          </div>
        )}

        {/* Credit */}
        {method === 'CREDIT' && (
          <div className="space-y-3">
            <div className="p-3 bg-orange-50 rounded-lg border border-orange-200">
              <p className="text-sm text-orange-700 font-medium">Credit Sale — Pay Later</p>
              <p className="text-xs text-orange-600 mt-1">
                Stock will be deducted immediately. Payment will be marked as pending until confirmed.
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Customer Name *</label>
              <input
                type="text"
                value={creditCustomer}
                onChange={(e) => setCreditCustomer(e.target.value)}
                placeholder="Full name of the customer"
                className="input"
                autoFocus
              />
            </div>
          </div>
        )}

        <button
          onClick={handlePay}
          disabled={loading}
          className={`w-full py-4 text-xl font-bold mt-4 rounded-lg text-white transition-colors ${
            method === 'CREDIT'
              ? 'bg-orange-500 hover:bg-orange-600 disabled:opacity-50'
              : 'btn-success'
          }`}
        >
          {loading
            ? 'Processing...'
            : method === 'CREDIT'
            ? 'Confirm Credit Sale'
            : `Complete ${method} Payment`}
        </button>
      </div>
    </div>
  );
}
