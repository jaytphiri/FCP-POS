import { useEffect } from 'react';
import { ReceiptData } from '../types';
import { n } from '../utils/num';

interface Props {
  receipt: ReceiptData;
  onClose: () => void;
}

const AGENT = 'http://127.0.0.1:9100';
const CASH_METHODS = ['CASH', 'SPLIT'];

export default function ReceiptModal({ receipt, onClose }: Props) {
  const isCash = CASH_METHODS.includes((receipt.paymentMethod ?? '').toUpperCase());

  const openDrawer = async () => {
    try {
      await fetch(`${AGENT}/drawer`, { method: 'POST' });
    } catch {
      // Agent not running — silent for auto-open; manual button gives feedback
    }
  };

  // Auto-open cash drawer when the modal appears for cash/split transactions
  useEffect(() => {
    if (isCash) openDrawer();
  }, []);

  const handleBrowserPrint = () => {
    window.print();
  };

  const handleEscPosPrint = async () => {
    try {
      const response = await fetch(`${AGENT}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ receipt }),
      });
      if (response.ok) {
        if (isCash) await openDrawer();
        alert('Printed successfully');
      } else {
        alert('Print agent error');
      }
    } catch {
      alert('Print agent not running. Use browser print or start the print agent.');
    }
  };

  const handleOpenDrawer = async () => {
    try {
      const res = await fetch(`${AGENT}/drawer`, { method: 'POST' });
      if (!res.ok) alert('Drawer error — check print agent logs');
    } catch {
      alert('Print agent not running');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
        <div className="p-4 border-b flex justify-between items-center">
          <h2 className="text-lg font-bold">Receipt</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl">×</button>
        </div>

        {/* Receipt Preview */}
        <div id="receipt-print" className="p-4 font-mono text-sm">
          <div className="text-center mb-2">
            <div className="font-bold text-base">{receipt.storeName}</div>
            {receipt.storeAddress && <div className="text-xs">{receipt.storeAddress}</div>}
            {receipt.storePhone && <div className="text-xs">{receipt.storePhone}</div>}
            <div className="text-xs">{receipt.branchName}</div>
          </div>

          <div className="border-t border-dashed border-gray-400 my-2" />

          <div className="text-xs space-y-0.5">
            <div>Receipt: {receipt.saleNumber}</div>
            <div>Date: {new Date(receipt.date).toLocaleString()}</div>
            <div>Cashier: {receipt.cashierName}</div>
          </div>

          <div className="border-t border-dashed border-gray-400 my-2" />

          <table className="w-full text-xs">
            <thead>
              <tr className="border-b">
                <th className="text-left">Item</th>
                <th className="text-right">Qty</th>
                <th className="text-right">Price</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {receipt.items.map((item, i) => (
                <tr key={i}>
                  <td className="py-0.5">{item.name}</td>
                  <td className="text-right">{item.qty}</td>
                  <td className="text-right">{n(item.price).toFixed(2)}</td>
                  <td className="text-right">{n(item.total).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="border-t border-dashed border-gray-400 my-2" />

          <div className="text-xs space-y-0.5">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{receipt.currency}{n(receipt.subtotal).toFixed(2)}</span>
            </div>
            {n(receipt.discountTotal) > 0 && (
              <div className="flex justify-between">
                <span>Discount</span>
                <span>-{receipt.currency}{n(receipt.discountTotal).toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Tax</span>
              <span>{receipt.currency}{n(receipt.taxAmount).toFixed(2)}</span>
            </div>
            <div className="flex justify-between font-bold text-sm border-t pt-1">
              <span>TOTAL</span>
              <span>{receipt.currency}{n(receipt.total).toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span>Payment</span>
              <span>{receipt.paymentMethod}</span>
            </div>
          </div>

          <div className="border-t border-dashed border-gray-400 my-2" />

          <div className="text-center text-xs">{receipt.footer}</div>
        </div>

        {/* Actions */}
        <div className="p-4 border-t space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button onClick={handleBrowserPrint} className="btn-primary">
              Browser Print
            </button>
            <button onClick={handleEscPosPrint} className="btn-secondary">
              ESC/POS Print
            </button>
          </div>
          <button onClick={handleOpenDrawer} className="btn-secondary w-full text-sm">
            Open Cash Drawer
          </button>
          <button onClick={onClose} className="btn-secondary w-full">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
