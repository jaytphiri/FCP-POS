import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { Product, Category, ProductBatch } from '../types';
import { n } from '../utils/num';

export default function AdminProducts() {
  const { config } = useAuthStore();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [showBatchModal, setShowBatchModal] = useState<Product | null>(null);

  const [form, setForm] = useState({
    name: '', sku: '', barcode: '', genericName: '', categoryId: '',
    costPrice: '', markupPercent: '', defaultSellPrice: '', unit: 'pcs',
    otcVisible: true, isRestricted: false, requiresPrescription: false,
    taxRate: '', expiryAlertDays: '',
  });

  // Inline batch for new product creation
  const [batchForm, setBatchForm] = useState({
    addBatch: false, batchNo: '', expiryDate: '', qty: '',
  });

  // Add-to-existing-product batch modal
  const [addBatchForm, setAddBatchForm] = useState({
    batchId: '', batchNo: '', expiryDate: '', qty: '', costPrice: '',
  });

  const currency = config?.currency.symbol || '$';

  const fetchProducts = async () => {
    const { data } = await api.get('/products', { params: { search, page, limit: 30 } });
    setProducts(data.data);
    setTotal(data.total);
  };

  const fetchCategories = async () => {
    const { data } = await api.get('/products/meta/categories');
    setCategories(data);
  };

  useEffect(() => { fetchCategories(); }, []);
  useEffect(() => { fetchProducts(); }, [search, page]);

  // Auto-calculate sell price from cost + markup
  const costVal = parseFloat(form.costPrice) || 0;
  const markupVal = parseFloat(form.markupPercent) || 0;
  const calculatedPrice = costVal > 0 ? costVal * (1 + markupVal / 100) : 0;

  // When cost or markup changes, auto-fill sell price
  useEffect(() => {
    if (costVal > 0 && markupVal >= 0) {
      setForm((f) => ({ ...f, defaultSellPrice: calculatedPrice.toFixed(2) }));
    }
  }, [form.costPrice, form.markupPercent]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '', sku: '', barcode: '', genericName: '', categoryId: '',
      costPrice: '', markupPercent: '', defaultSellPrice: '', unit: 'pcs',
      otcVisible: true, isRestricted: false, requiresPrescription: false,
      taxRate: '', expiryAlertDays: '',
    });
    setBatchForm({ addBatch: false, batchNo: '', expiryDate: '', qty: '' });
    setShowForm(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      name: p.name, sku: p.sku, barcode: p.barcode || '', genericName: p.genericName || '',
      categoryId: p.categoryId || '', costPrice: String(p.costPrice || ''),
      markupPercent: String(p.markupPercent || ''),
      defaultSellPrice: String(p.defaultSellPrice),
      unit: p.unit, otcVisible: p.otcVisible, isRestricted: p.isRestricted,
      requiresPrescription: p.requiresPrescription,
      taxRate: p.taxRate != null ? String(p.taxRate) : '',
      expiryAlertDays: p.expiryAlertDays != null ? String(p.expiryAlertDays) : '',
    });
    setBatchForm({ addBatch: false, batchNo: '', expiryDate: '', qty: '' });
    setShowForm(true);
  };

  const handleSave = async () => {
    try {
      const payload: any = {
        ...form,
        costPrice: parseFloat(form.costPrice) || 0,
        markupPercent: parseFloat(form.markupPercent) || 0,
        defaultSellPrice: parseFloat(form.defaultSellPrice) || 0,
        taxRate: form.taxRate ? parseFloat(form.taxRate) : null,
        categoryId: form.categoryId || null,
        expiryAlertDays: form.expiryAlertDays ? parseInt(form.expiryAlertDays) : null,
      };

      // Include batch data for new products
      if (!editing && batchForm.addBatch && parseInt(batchForm.qty) > 0) {
        payload.batch = {
          batchNo: batchForm.batchNo,
          expiryDate: batchForm.expiryDate || null,
          qty: parseInt(batchForm.qty),
        };
      }

      if (editing) {
        await api.put(`/products/${editing.id}`, payload);
        toast.success('Product updated');
      } else {
        await api.post('/products', payload);
        toast.success('Product created');
      }
      setShowForm(false);
      fetchProducts();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to save');
    }
  };

  const handleAddBatch = async () => {
    if (!showBatchModal) return;
    try {
      const payload: any = {
        qty: parseInt(addBatchForm.qty),
        costPrice: parseFloat(addBatchForm.costPrice) || showBatchModal.costPrice || 0,
      };
      if (addBatchForm.batchId) {
        payload.batchId = addBatchForm.batchId;
      } else {
        payload.batchNo = addBatchForm.batchNo;
        payload.expiryDate = addBatchForm.expiryDate || null;
      }

      await api.post(`/products/${showBatchModal.id}/batches`, payload);
      toast.success('Stock added');
      setShowBatchModal(null);
      fetchProducts();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to add stock');
    }
  };

  const openBatchModal = (p: Product) => {
    setShowBatchModal(p);
    setAddBatchForm({
      batchId: '', batchNo: '', expiryDate: '', qty: '',
      costPrice: String(p.costPrice || ''),
    });
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Deactivate this product?')) return;
    await api.delete(`/products/${id}`);
    toast.success('Product deactivated');
    fetchProducts();
  };

  return (
    <div className="p-4 max-w-7xl mx-auto">
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-2xl font-bold">Products</h1>
        <button onClick={openCreate} className="btn-primary">+ Add Product</button>
      </div>

      <input
        value={search}
        onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        placeholder="Search products..."
        className="input mb-4"
      />

      <table className="w-full text-sm bg-white rounded-lg overflow-hidden shadow-sm">
        <thead className="bg-gray-50">
          <tr>
            <th className="text-left p-3">Name</th>
            <th className="text-left p-3">SKU</th>
            <th className="text-left p-3">Category</th>
            <th className="text-right p-3">Cost</th>
            <th className="text-right p-3">Markup</th>
            <th className="text-right p-3">Sell Price</th>
            <th className="text-right p-3">Stock</th>
            <th className="text-center p-3">Flags</th>
            <th className="text-center p-3">Actions</th>
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.id} className="border-t hover:bg-gray-50">
              <td className="p-3 font-medium">{p.name}</td>
              <td className="p-3 text-gray-500">{p.sku}</td>
              <td className="p-3">{p.category?.name || '-'}</td>
              <td className="p-3 text-right text-gray-500">{currency}{n(p.costPrice).toFixed(2)}</td>
              <td className="p-3 text-right text-gray-500">{p.markupPercent || 0}%</td>
              <td className="p-3 text-right font-medium">{currency}{n(p.effectivePrice).toFixed(2)}</td>
              <td className={`p-3 text-right ${p.totalStock <= 10 ? 'text-red-600 font-bold' : ''}`}>
                {p.totalStock}
              </td>
              <td className="p-3 text-center space-x-1">
                {p.isRestricted && <span className="badge-red">Rx</span>}
                {!p.otcVisible && <span className="badge-gray">Hidden</span>}
              </td>
              <td className="p-3 text-center space-x-1">
                <button onClick={() => openEdit(p)} className="text-blue-600 hover:underline text-xs">Edit</button>
                <button onClick={() => openBatchModal(p)} className="text-green-600 hover:underline text-xs">+Stock</button>
                <button onClick={() => handleDelete(p.id)} className="text-red-600 hover:underline text-xs">Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex justify-between items-center mt-4">
        <span className="text-sm text-gray-500">Showing {products.length} of {total}</span>
        <div className="flex gap-2">
          <button onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1} className="btn-secondary text-sm">Previous</button>
          <button onClick={() => setPage(page + 1)} disabled={products.length < 30} className="btn-secondary text-sm">Next</button>
        </div>
      </div>

      {/* Product Form Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl p-6 max-h-[90vh] overflow-auto">
            <h2 className="text-xl font-bold mb-4">{editing ? 'Edit' : 'New'} Product</h2>

            {/* Basic Info */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">Name *</label>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">SKU *</label>
                <input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className="input" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Barcode</label>
                <input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className="input" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Generic Name</label>
                <input value={form.genericName} onChange={(e) => setForm({ ...form, genericName: e.target.value })} className="input" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Category</label>
                <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="input">
                  <option value="">None</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Unit</label>
                <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="input">
                  {['pcs', 'box', 'bottle', 'strip', 'tube', 'sachet', 'roll'].map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Pricing Section */}
            <div className="mt-4 p-4 bg-blue-50 rounded-lg">
              <h3 className="text-sm font-bold text-blue-800 mb-3">Pricing</h3>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1">Cost Price (Buying) *</label>
                  <input
                    type="number" step="0.01"
                    value={form.costPrice}
                    onChange={(e) => setForm({ ...form, costPrice: e.target.value })}
                    className="input"
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Markup %</label>
                  <input
                    type="number" step="0.1"
                    value={form.markupPercent}
                    onChange={(e) => setForm({ ...form, markupPercent: e.target.value })}
                    className="input"
                    placeholder="e.g., 30"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Sell Price (auto-calculated)</label>
                  <input
                    type="number" step="0.01"
                    value={form.defaultSellPrice}
                    onChange={(e) => setForm({ ...form, defaultSellPrice: e.target.value })}
                    className="input font-bold"
                    placeholder="0.00"
                  />
                </div>
              </div>
              {costVal > 0 && markupVal > 0 && (
                <div className="mt-2 text-sm text-blue-700">
                  Profit per unit: {currency}{(calculatedPrice - costVal).toFixed(2)} | Margin: {((1 - costVal / calculatedPrice) * 100).toFixed(1)}%
                </div>
              )}
            </div>

            {/* Tax & Expiry */}
            <div className="grid grid-cols-2 gap-3 mt-3">
              <div>
                <label className="block text-sm font-medium mb-1">Tax Rate (blank = default)</label>
                <input type="number" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} className="input" step="0.01" placeholder="e.g., 0.16" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Expiry Alert (days before)</label>
                <input type="number" value={form.expiryAlertDays} onChange={(e) => setForm({ ...form, expiryAlertDays: e.target.value })} className="input" placeholder="e.g., 90, 180, 365" />
              </div>
            </div>

            {/* Flags */}
            <div className="flex gap-6 mt-3">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.otcVisible} onChange={(e) => setForm({ ...form, otcVisible: e.target.checked })} />
                <span className="text-sm">Visible in OTC catalog</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.isRestricted} onChange={(e) => setForm({ ...form, isRestricted: e.target.checked })} />
                <span className="text-sm">Restricted (Rx only)</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.requiresPrescription} onChange={(e) => setForm({ ...form, requiresPrescription: e.target.checked })} />
                <span className="text-sm">Requires Prescription</span>
              </label>
            </div>

            {/* Inline Batch (new product only) */}
            {!editing && (
              <div className="mt-4 p-4 bg-green-50 rounded-lg">
                <label className="flex items-center gap-2 mb-3">
                  <input
                    type="checkbox"
                    checked={batchForm.addBatch}
                    onChange={(e) => setBatchForm({ ...batchForm, addBatch: e.target.checked })}
                  />
                  <span className="text-sm font-bold text-green-800">Add initial stock</span>
                </label>
                {batchForm.addBatch && (
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-sm font-medium mb-1">Batch No</label>
                      <input
                        value={batchForm.batchNo}
                        onChange={(e) => setBatchForm({ ...batchForm, batchNo: e.target.value })}
                        className="input" placeholder="e.g., B001"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1">Expiry Date</label>
                      <input
                        type="date"
                        value={batchForm.expiryDate}
                        onChange={(e) => setBatchForm({ ...batchForm, expiryDate: e.target.value })}
                        className="input"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1">Quantity *</label>
                      <input
                        type="number" min="1"
                        value={batchForm.qty}
                        onChange={(e) => setBatchForm({ ...batchForm, qty: e.target.value })}
                        className="input" placeholder="0"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Existing batches (edit mode) */}
            {editing && editing.batches && editing.batches.length > 0 && (
              <div className="mt-4">
                <h3 className="text-sm font-bold mb-2">Current Batches</h3>
                <div className="bg-gray-50 rounded-lg p-3">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-gray-500">
                        <th className="text-left p-1">Batch</th>
                        <th className="text-left p-1">Expiry</th>
                        <th className="text-right p-1">Qty</th>
                        <th className="text-right p-1">Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {editing.batches.map((b: ProductBatch) => (
                        <tr key={b.id} className="border-t border-gray-200">
                          <td className="p-1">{b.batchNo}</td>
                          <td className="p-1">{b.expiryDate ? new Date(b.expiryDate).toLocaleDateString() : 'N/A'}</td>
                          <td className="p-1 text-right">{b.qtyOnHand}</td>
                          <td className="p-1 text-right">{currency}{n(b.costPrice).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex gap-3 justify-end mt-6">
              <button onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleSave} className="btn-primary">Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Add Stock Modal */}
      {showBatchModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6">
            <h2 className="text-xl font-bold mb-2">Add Stock — {showBatchModal.name}</h2>
            <p className="text-sm text-gray-500 mb-4">Current stock: {showBatchModal.totalStock} {showBatchModal.unit}</p>

            {/* Pick existing batch or create new */}
            {showBatchModal.batches && showBatchModal.batches.length > 0 && (
              <div className="mb-4">
                <label className="block text-sm font-medium mb-1">Add to existing batch (or leave blank for new)</label>
                <select
                  value={addBatchForm.batchId}
                  onChange={(e) => setAddBatchForm({ ...addBatchForm, batchId: e.target.value })}
                  className="input"
                >
                  <option value="">-- Create new batch --</option>
                  {showBatchModal.batches.map((b: ProductBatch) => (
                    <option key={b.id} value={b.id}>
                      {b.batchNo} | Exp: {b.expiryDate ? new Date(b.expiryDate).toLocaleDateString() : 'N/A'} | Qty: {b.qtyOnHand}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!addBatchForm.batchId && (
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="block text-sm font-medium mb-1">Batch No</label>
                  <input
                    value={addBatchForm.batchNo}
                    onChange={(e) => setAddBatchForm({ ...addBatchForm, batchNo: e.target.value })}
                    className="input" placeholder="e.g., B002"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Expiry Date</label>
                  <input
                    type="date"
                    value={addBatchForm.expiryDate}
                    onChange={(e) => setAddBatchForm({ ...addBatchForm, expiryDate: e.target.value })}
                    className="input"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 mb-4">
              <div>
                <label className="block text-sm font-medium mb-1">Quantity to Add *</label>
                <input
                  type="number" min="1"
                  value={addBatchForm.qty}
                  onChange={(e) => setAddBatchForm({ ...addBatchForm, qty: e.target.value })}
                  className="input" placeholder="0"
                />
              </div>
              {!addBatchForm.batchId && (
                <div>
                  <label className="block text-sm font-medium mb-1">Cost Price</label>
                  <input
                    type="number" step="0.01"
                    value={addBatchForm.costPrice}
                    onChange={(e) => setAddBatchForm({ ...addBatchForm, costPrice: e.target.value })}
                    className="input"
                  />
                </div>
              )}
            </div>

            <div className="flex gap-3 justify-end">
              <button onClick={() => setShowBatchModal(null)} className="btn-secondary">Cancel</button>
              <button
                onClick={handleAddBatch}
                disabled={!addBatchForm.qty || parseInt(addBatchForm.qty) < 1}
                className="btn-primary"
              >
                Add Stock
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
