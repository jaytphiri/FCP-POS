import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { n } from '../utils/num';

export default function AdminInventory() {
  const { config } = useAuthStore();
  const [tab, setTab] = useState<'movements' | 'receive' | 'expiry' | 'suppliers'>('movements');
  const [movements, setMovements] = useState<any[]>([]);
  const [expiryItems, setExpiryItems] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);

  // Receiving form
  const [supplierId, setSupplierId] = useState('');
  const [receiveItems, setReceiveItems] = useState<any[]>([{ productId: '', batchNo: '', qty: 1, costPrice: 0, expiryDate: '' }]);
  const [receiveNotes, setReceiveNotes] = useState('');

  // Adjustment form
  const [showAdjust, setShowAdjust] = useState(false);
  const [adjustProduct, setAdjustProduct] = useState('');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const currency = config?.currency.symbol || '$';

  useEffect(() => {
    if (tab === 'movements') fetchMovements();
    if (tab === 'expiry') fetchExpiry();
    if (tab === 'receive' || tab === 'suppliers') fetchSuppliers();
    fetchProducts();
  }, [tab]);

  const fetchMovements = async () => {
    const { data } = await api.get('/inventory/movements', { params: { limit: 100 } });
    setMovements(data.data);
  };

  const fetchExpiry = async () => {
    const { data } = await api.get('/inventory/near-expiry', { params: { days: 90 } });
    setExpiryItems(data);
  };

  const fetchSuppliers = async () => {
    const { data } = await api.get('/inventory/suppliers');
    setSuppliers(data);
  };

  const fetchProducts = async () => {
    const { data } = await api.get('/products', { params: { limit: 500 } });
    setProducts(data.data);
  };

  const handleReceive = async () => {
    if (!supplierId) return toast.error('Select a supplier');
    const validItems = receiveItems.filter((i) => i.productId && i.qty > 0);
    if (validItems.length === 0) return toast.error('Add at least one item');

    try {
      const { data } = await api.post('/inventory/receive', {
        supplierId,
        items: validItems,
        notes: receiveNotes,
      });
      toast.success(`Stock received: ${data.receiptNo}`);
      setReceiveItems([{ productId: '', batchNo: '', qty: 1, costPrice: 0, expiryDate: '' }]);
      setReceiveNotes('');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to receive');
    }
  };

  const handleAdjust = async () => {
    if (!adjustProduct || !adjustQty || !adjustReason) return toast.error('Fill all fields');
    try {
      await api.post('/inventory/adjust', {
        productId: adjustProduct,
        qtyChange: parseInt(adjustQty),
        reason: adjustReason,
      });
      toast.success('Stock adjusted');
      setShowAdjust(false);
      setAdjustProduct(''); setAdjustQty(''); setAdjustReason('');
      fetchMovements();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to adjust');
    }
  };

  const addReceiveRow = () => {
    setReceiveItems([...receiveItems, { productId: '', batchNo: '', qty: 1, costPrice: 0, expiryDate: '' }]);
  };

  const updateReceiveRow = (idx: number, field: string, value: any) => {
    setReceiveItems(receiveItems.map((item, i) => (i === idx ? { ...item, [field]: value } : item)));
  };

  return (
    <div className="p-4 max-w-7xl mx-auto">
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-2xl font-bold">Inventory Management</h1>
        <button onClick={() => setShowAdjust(true)} className="btn-secondary">Stock Adjustment</button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-4">
        {(['movements', 'receive', 'expiry', 'suppliers'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${tab === t ? 'bg-pharmacy text-white' : 'bg-gray-100 hover:bg-gray-200'}`}
          >
            {t === 'movements' ? 'Stock Movements' : t === 'receive' ? 'Receive Stock (GRN)' : t === 'expiry' ? 'Near-Expiry' : 'Suppliers'}
          </button>
        ))}
      </div>

      {/* Movements */}
      {tab === 'movements' && (
        <div className="bg-white rounded-lg shadow-sm overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left p-3">Date</th>
                <th className="text-left p-3">Product</th>
                <th className="text-left p-3">Type</th>
                <th className="text-right p-3">Qty Change</th>
                <th className="text-left p-3">Batch</th>
                <th className="text-left p-3">Reason</th>
                <th className="text-left p-3">User</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id} className="border-t">
                  <td className="p-3 text-xs">{new Date(m.createdAt).toLocaleString()}</td>
                  <td className="p-3">{m.product?.name}</td>
                  <td className="p-3"><span className={`badge ${m.qtyChange > 0 ? 'badge-green' : 'badge-red'}`}>{m.type}</span></td>
                  <td className={`p-3 text-right font-bold ${m.qtyChange > 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {m.qtyChange > 0 ? '+' : ''}{m.qtyChange}
                  </td>
                  <td className="p-3 text-xs">{m.batch?.batchNo || '-'}</td>
                  <td className="p-3 text-xs text-gray-500">{m.reason || '-'}</td>
                  <td className="p-3 text-xs">{m.user?.fullName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Receive Stock */}
      {tab === 'receive' && (
        <div className="card">
          <h2 className="font-bold mb-3">Receive Stock (Goods Received Note)</h2>
          <div className="flex gap-3 mb-3">
            <div className="flex-1">
              <label className="block text-sm font-medium mb-1">Supplier</label>
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="input">
                <option value="">Select supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium mb-1">Notes</label>
              <input value={receiveNotes} onChange={(e) => setReceiveNotes(e.target.value)} className="input" placeholder="Invoice #, etc." />
            </div>
          </div>

          <table className="w-full text-sm mb-3">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left p-2">Product</th>
                <th className="text-left p-2">Batch No</th>
                <th className="text-right p-2">Qty</th>
                <th className="text-right p-2">Cost Price</th>
                <th className="text-left p-2">Expiry Date</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {receiveItems.map((item, idx) => (
                <tr key={idx} className="border-t">
                  <td className="p-2">
                    <select value={item.productId} onChange={(e) => updateReceiveRow(idx, 'productId', e.target.value)} className="input text-sm">
                      <option value="">Select</option>
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </td>
                  <td className="p-2"><input value={item.batchNo} onChange={(e) => updateReceiveRow(idx, 'batchNo', e.target.value)} className="input text-sm" placeholder="BATCH-001" /></td>
                  <td className="p-2"><input type="number" value={item.qty} onChange={(e) => updateReceiveRow(idx, 'qty', parseInt(e.target.value) || 0)} className="input text-sm w-20" min={1} /></td>
                  <td className="p-2"><input type="number" value={item.costPrice} onChange={(e) => updateReceiveRow(idx, 'costPrice', parseFloat(e.target.value) || 0)} className="input text-sm w-24" step={0.01} /></td>
                  <td className="p-2"><input type="date" value={item.expiryDate} onChange={(e) => updateReceiveRow(idx, 'expiryDate', e.target.value)} className="input text-sm" /></td>
                  <td className="p-2"><button onClick={() => setReceiveItems(receiveItems.filter((_, i) => i !== idx))} className="text-red-500">×</button></td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex gap-3">
            <button onClick={addReceiveRow} className="btn-secondary text-sm">+ Add Row</button>
            <button onClick={handleReceive} className="btn-primary">Receive Stock</button>
          </div>
        </div>
      )}

      {/* Near-Expiry */}
      {tab === 'expiry' && (
        <div className="bg-white rounded-lg shadow-sm overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left p-3">Product</th>
                <th className="text-left p-3">Batch</th>
                <th className="text-right p-3">Qty</th>
                <th className="text-left p-3">Expiry Date</th>
                <th className="text-right p-3">Value</th>
              </tr>
            </thead>
            <tbody>
              {expiryItems.map((b) => {
                const isExpired = b.expiryDate && new Date(b.expiryDate) < new Date();
                return (
                  <tr key={b.id} className={`border-t ${isExpired ? 'bg-red-50' : ''}`}>
                    <td className="p-3">{b.product?.name}</td>
                    <td className="p-3">{b.batchNo}</td>
                    <td className="p-3 text-right">{b.qtyOnHand}</td>
                    <td className={`p-3 ${isExpired ? 'text-red-600 font-bold' : 'text-yellow-600'}`}>
                      {b.expiryDate ? new Date(b.expiryDate).toLocaleDateString() : 'N/A'}
                      {isExpired && ' (EXPIRED)'}
                    </td>
                    <td className="p-3 text-right">{currency}{(b.qtyOnHand * n(b.costPrice)).toFixed(2)}</td>
                  </tr>
                );
              })}
              {expiryItems.length === 0 && (
                <tr><td colSpan={5} className="text-center py-4 text-gray-400">No near-expiry items</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Suppliers */}
      {tab === 'suppliers' && (
        <div className="bg-white rounded-lg shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left p-3">Name</th>
                <th className="text-left p-3">Contact</th>
                <th className="text-left p-3">Phone</th>
                <th className="text-left p-3">Email</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} className="border-t">
                  <td className="p-3 font-medium">{s.name}</td>
                  <td className="p-3">{s.contact}</td>
                  <td className="p-3">{s.phone}</td>
                  <td className="p-3">{s.email}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Adjustment Modal */}
      {showAdjust && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
            <h2 className="text-xl font-bold mb-4">Stock Adjustment</h2>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium mb-1">Product</label>
                <select value={adjustProduct} onChange={(e) => setAdjustProduct(e.target.value)} className="input">
                  <option value="">Select</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Quantity Change (+ or -)</label>
                <input type="number" value={adjustQty} onChange={(e) => setAdjustQty(e.target.value)} className="input" placeholder="e.g., -5 or +10" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Reason</label>
                <input value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} className="input" placeholder="Reason for adjustment" />
              </div>
            </div>
            <div className="flex gap-3 justify-end mt-4">
              <button onClick={() => setShowAdjust(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleAdjust} className="btn-primary">Adjust</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
