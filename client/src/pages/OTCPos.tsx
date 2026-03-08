import { useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { getSocket } from '../services/socket';
import { Product, DispenseOrder, ReceiptData } from '../types';
import { n } from '../utils/num';
import ReceiptModal from '../components/ReceiptModal';
import PaymentModal from '../components/PaymentModal';
import ReturnsModal from '../components/ReturnsModal';
import CreditPendingModal from '../components/CreditPendingModal';

export default function OTCPos() {
  const { config } = useAuthStore();
  const cart = useCartStore();
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [dispenseQueue, setDispenseQueue] = useState<DispenseOrder[]>([]);
  const [showPayment, setShowPayment] = useState(false);
  const [showReturns, setShowReturns] = useState(false);
  const [showCreditPending, setShowCreditPending] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [loading, setLoading] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const fetchProducts = useCallback(async (q: string) => {
    try {
      const { data } = await api.get('/products', { params: { search: q, limit: 30 } });
      setProducts(data.data);
    } catch {
      // Silently fail for search
    }
  }, []);

  const fetchDispenseQueue = useCallback(async () => {
    try {
      const { data } = await api.get('/dispense/queue');
      setDispenseQueue(data);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    fetchProducts('');
    fetchDispenseQueue();

    const socket = getSocket();
    if (socket) {
      socket.on('dispense:new', () => fetchDispenseQueue());
      socket.on('dispense:completed', () => fetchDispenseQueue());
      socket.on('dispense:cancelled', () => fetchDispenseQueue());
      return () => {
        socket.off('dispense:new');
        socket.off('dispense:completed');
        socket.off('dispense:cancelled');
      };
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => fetchProducts(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const addProductToCart = (product: Product) => {
    const taxRate = n(product.taxRate ?? config?.tax.defaultRate ?? 0.16);
    const costPrice = n(product.batches[0]?.costPrice ?? 0);
    cart.addItem({
      productId: product.id,
      productName: product.name,
      qty: 1,
      sellPrice: n(product.effectivePrice),
      costPrice,
      discount: 0,
      taxRate,
      unit: product.unit,
      isFromDispense: false,
      maxQty: product.totalStock,
    });
    setSearch('');
    searchRef.current?.focus();
  };

  const loadDispenseOrder = (order: DispenseOrder) => {
    cart.clearCart();
    cart.setDispenseOrder(order.id);
    cart.setCustomerName(order.patientName);

    for (const item of order.items) {
      const qty = item.qtyRequested;
      cart.addItem({
        productId: item.productId,
        productName: item.product.name,
        qty,
        sellPrice: n(item.lockedPrice),
        costPrice: 0,
        discount: 0,
        taxRate: config?.tax.defaultRate ?? 0.16,
        unit: item.product.unit,
        isFromDispense: true,
        maxQty: qty,
        schemePrice: n(item.schemePrice ?? 0),
      });
    }

    toast.success(`Loaded dispense order: ${order.orderNumber}`);
  };

  const handleCheckout = async (paymentMethod: string, paymentDetails?: any) => {
    if (cart.items.length === 0) return toast.error('Cart is empty');
    setLoading(true);

    // Calculate scheme amount from dispense items
    const schemeAmount = cart.items.reduce((sum, item) => {
      return sum + (item.schemePrice ?? 0) * item.qty;
    }, 0);

    // Extract customerName from credit payment details
    const customerName = paymentDetails?.creditCustomerName || cart.customerName || null;

    try {
      const { data } = await api.post('/sales/checkout', {
        items: cart.items.map((i) => ({
          productId: i.productId,
          qty: i.qty,
          sellPrice: i.sellPrice,
          costPrice: i.costPrice,
          discount: i.discount,
          taxRate: i.taxRate,
          isFromDispense: i.isFromDispense,
        })),
        paymentMethod,
        paymentDetails: paymentMethod === 'CREDIT' ? undefined : paymentDetails,
        customerName,
        dispenseOrderId: cart.dispenseOrderId,
        schemeAmount,
      });

      setReceipt(data.receipt);
      cart.clearCart();
      setShowPayment(false);
      fetchProducts('');
      fetchDispenseQueue();

      if (paymentMethod === 'CREDIT') {
        toast.success(`Credit sale recorded: ${data.saleNumber} — payment pending`);
      } else {
        toast.success(`Sale completed: ${data.saleNumber}`);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Checkout failed');
    } finally {
      setLoading(false);
    }
  };

  const currency = config?.currency.symbol || '$';

  // Scheme breakdown for cart summary
  const schemeTotal = cart.items.reduce((sum, i) => sum + (i.schemePrice ?? 0) * i.qty, 0);
  const hasScheme = schemeTotal > 0;

  return (
    <div className="flex h-[calc(100vh-48px)]">
      {/* Left: Product Search & Dispense Queue */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Search Bar + Action Buttons */}
        <div className="p-3 bg-white border-b flex gap-2">
          <input
            ref={searchRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Scan barcode or search product..."
            className="input text-lg flex-1"
            autoFocus
          />
          <button
            onClick={() => setShowReturns(true)}
            className="btn-secondary text-sm px-3 whitespace-nowrap"
            title="Process a return using receipt number"
          >
            Returns
          </button>
          <button
            onClick={() => setShowCreditPending(true)}
            className="text-sm px-3 py-2 bg-orange-100 hover:bg-orange-200 text-orange-700 rounded-lg font-medium whitespace-nowrap"
            title="View and confirm pending credit sales"
          >
            Credits
          </button>
        </div>

        {/* Product Grid */}
        <div className="flex-1 overflow-auto p-3">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
            {products.map((p) => (
              <button
                key={p.id}
                onClick={() => addProductToCart(p)}
                disabled={p.totalStock <= 0}
                className={`card text-left hover:shadow-md transition-shadow ${
                  p.totalStock <= 0 ? 'opacity-50' : 'cursor-pointer'
                }`}
              >
                <div className="font-medium text-sm leading-tight truncate">{p.name}</div>
                <div className="text-xs text-gray-500 mt-1">{p.sku}</div>
                <div className="flex justify-between items-end mt-2">
                  <span className="text-lg font-bold text-pharmacy">
                    {currency}{n(p.effectivePrice).toFixed(2)}
                  </span>
                  <span className={`text-xs ${p.totalStock <= 10 ? 'text-red-600 font-medium' : 'text-gray-500'}`}>
                    Stock: {p.totalStock}
                  </span>
                </div>
              </button>
            ))}
            {products.length === 0 && (
              <div className="col-span-full text-center text-gray-400 py-8">
                {search ? 'No products found' : 'Start typing to search products'}
              </div>
            )}
          </div>
        </div>

        {/* Dispense Queue */}
        {dispenseQueue.length > 0 && (
          <div className="border-t bg-yellow-50 p-3 max-h-48 overflow-auto">
            <h3 className="font-bold text-sm text-yellow-800 mb-2">
              Dispense Queue ({dispenseQueue.length})
            </h3>
            <div className="space-y-1">
              {dispenseQueue.map((order) => (
                <button
                  key={order.id}
                  onClick={() => loadDispenseOrder(order)}
                  className="w-full text-left p-2 bg-white rounded-lg border border-yellow-200 hover:bg-yellow-100 transition-colors"
                >
                  <div className="flex justify-between">
                    <span className="font-medium text-sm">{order.orderNumber}</span>
                    <span className="text-xs text-gray-500">
                      {new Date(order.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-xs text-gray-600">
                    Patient: {order.patientName} | By: {order.pharmacist.fullName} | {order.items.length} items
                    {order.schemeName && <span className="ml-2 text-blue-600">[{order.schemeName}]</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right: Cart */}
      <div className="w-96 bg-white border-l flex flex-col">
        <div className="p-3 border-b bg-gray-50">
          <h2 className="font-bold text-lg">Cart</h2>
          {cart.dispenseOrderId && (
            <div className="text-xs text-yellow-700 bg-yellow-100 px-2 py-1 rounded mt-1">
              Dispense Order Loaded
            </div>
          )}
          <input
            type="text"
            value={cart.customerName}
            onChange={(e) => cart.setCustomerName(e.target.value)}
            placeholder="Customer name (optional)"
            className="input text-sm mt-2"
          />
        </div>

        {/* Cart Items */}
        <div className="flex-1 overflow-auto p-2 space-y-1">
          {cart.items.map((item) => (
            <div key={item.productId} className="p-2 border rounded-lg">
              <div className="flex justify-between items-start">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{item.productName}</div>
                  <div className="flex gap-1 mt-0.5">
                    {item.isFromDispense && <span className="badge-yellow text-[10px]">Rx</span>}
                    {(item.schemePrice ?? 0) > 0 && (
                      <span className="text-[10px] bg-blue-100 text-blue-700 px-1 rounded">
                        Scheme
                      </span>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => cart.removeItem(item.productId)}
                  className="text-red-500 hover:text-red-700 ml-2 text-lg leading-none"
                >
                  ×
                </button>
              </div>
              <div className="flex items-center gap-2 mt-1">
                <div className="flex items-center border rounded">
                  <button
                    onClick={() => cart.updateQty(item.productId, item.qty - 1)}
                    className="px-2 py-0.5 hover:bg-gray-100"
                  >−</button>
                  <input
                    type="number"
                    value={item.qty}
                    onChange={(e) => cart.updateQty(item.productId, parseInt(e.target.value) || 1)}
                    className="w-12 text-center text-sm border-x py-0.5"
                    min={1}
                    max={item.maxQty}
                  />
                  <button
                    onClick={() => cart.updateQty(item.productId, item.qty + 1)}
                    className="px-2 py-0.5 hover:bg-gray-100"
                  >+</button>
                </div>
                <span className="text-xs text-gray-500">× {currency}{n(item.sellPrice).toFixed(2)}</span>
                <span className="text-sm font-bold ml-auto">
                  {currency}{(n(item.sellPrice) * item.qty - n(item.discount)).toFixed(2)}
                </span>
              </div>
              {(item.schemePrice ?? 0) > 0 && (
                <div className="mt-1 text-xs text-blue-600">
                  Scheme: {currency}{(n(item.schemePrice) * item.qty).toFixed(2)} | Patient: {currency}{((n(item.sellPrice) - n(item.schemePrice)) * item.qty).toFixed(2)}
                </div>
              )}
              {!item.isFromDispense && (
                <div className="mt-1">
                  <input
                    type="number"
                    value={item.discount}
                    onChange={(e) => cart.updateDiscount(item.productId, parseFloat(e.target.value) || 0)}
                    placeholder="Discount"
                    className="w-24 text-xs border rounded px-2 py-0.5"
                    min={0}
                    step={0.01}
                  />
                </div>
              )}
            </div>
          ))}
          {cart.items.length === 0 && (
            <div className="text-center text-gray-400 py-8">Cart is empty</div>
          )}
        </div>

        {/* Cart Totals */}
        <div className="border-t p-3 space-y-1 bg-gray-50">
          <div className="flex justify-between text-sm">
            <span>Subtotal</span>
            <span>{currency}{cart.getSubtotal().toFixed(2)}</span>
          </div>
          {cart.getDiscountTotal() > 0 && (
            <div className="flex justify-between text-sm text-green-600">
              <span>Discount</span>
              <span>-{currency}{cart.getDiscountTotal().toFixed(2)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm">
            <span>Tax</span>
            <span>{currency}{cart.getTaxTotal().toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-xl font-bold border-t pt-2">
            <span>Total</span>
            <span>{currency}{cart.getTotal().toFixed(2)}</span>
          </div>
          {hasScheme && (
            <div className="border-t pt-1 space-y-0.5">
              <div className="flex justify-between text-xs text-blue-600">
                <span>Scheme Billed</span>
                <span>{currency}{schemeTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-xs text-green-600 font-medium">
                <span>Patient Co-Pay</span>
                <span>{currency}{(cart.getTotal() - schemeTotal).toFixed(2)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="p-3 border-t space-y-2">
          <button
            onClick={() => setShowPayment(true)}
            disabled={cart.items.length === 0 || loading}
            className="btn-success w-full py-4 text-xl font-bold"
          >
            {loading ? 'Processing...' : 'Pay'}
          </button>
          <button
            onClick={() => cart.clearCart()}
            disabled={cart.items.length === 0}
            className="btn-secondary w-full"
          >
            Clear Cart
          </button>
        </div>
      </div>

      {/* Payment Modal */}
      {showPayment && (
        <PaymentModal
          total={cart.getTotal()}
          currency={currency}
          onConfirm={handleCheckout}
          onClose={() => setShowPayment(false)}
          loading={loading}
          customerName={cart.customerName}
        />
      )}

      {/* Receipt Modal */}
      {receipt && (
        <ReceiptModal
          receipt={receipt}
          onClose={() => setReceipt(null)}
        />
      )}

      {/* Returns Modal */}
      {showReturns && (
        <ReturnsModal onClose={() => setShowReturns(false)} />
      )}

      {/* Credit Pending Modal */}
      {showCreditPending && (
        <CreditPendingModal onClose={() => setShowCreditPending(false)} />
      )}
    </div>
  );
}
