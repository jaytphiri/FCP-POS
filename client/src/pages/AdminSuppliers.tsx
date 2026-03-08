import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';

interface Supplier {
  id: string;
  name: string;
  contact: string;
  phone: string;
  email: string;
  address: string;
  leadDays: number;
  isActive: boolean;
  createdAt: string;
  _count: { batches: number; purchaseOrders: number };
}

const EMPTY_FORM = { name: '', contact: '', phone: '', email: '', address: '', leadDays: 7 };

export default function AdminSuppliers() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const fetchSuppliers = async () => {
    try {
      const { data } = await api.get('/suppliers');
      setSuppliers(data);
    } catch {
      toast.error('Failed to load suppliers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchSuppliers(); }, []);

  const openNew = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setForm({ name: s.name, contact: s.contact, phone: s.phone, email: s.email, address: s.address, leadDays: s.leadDays });
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) return toast.error('Supplier name is required');
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/suppliers/${editing.id}`, form);
        toast.success('Supplier updated');
      } else {
        await api.post('/suppliers', form);
        toast.success('Supplier added');
      }
      setShowForm(false);
      fetchSuppliers();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (s: Supplier) => {
    const linked = s._count.batches + s._count.purchaseOrders;
    const msg = linked > 0
      ? `"${s.name}" has ${linked} linked record(s) and will be deactivated instead of deleted. Continue?`
      : `Delete supplier "${s.name}"? This cannot be undone.`;
    if (!confirm(msg)) return;

    setDeleting(s.id);
    try {
      const { data } = await api.delete(`/suppliers/${s.id}`);
      toast.success(data.message);
      fetchSuppliers();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to delete');
    } finally {
      setDeleting(null);
    }
  };

  const handleToggleActive = async (s: Supplier) => {
    try {
      await api.put(`/suppliers/${s.id}`, { ...s, isActive: !s.isActive });
      toast.success(s.isActive ? 'Supplier deactivated' : 'Supplier reactivated');
      fetchSuppliers();
    } catch {
      toast.error('Failed to update');
    }
  };

  const visible = suppliers.filter((s) => showInactive || s.isActive);

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Suppliers</h1>
          <p className="text-sm text-gray-500 mt-0.5">{suppliers.filter((s) => s.isActive).length} active suppliers</p>
        </div>
        <div className="flex gap-2 items-center">
          <label className="flex items-center gap-1.5 text-sm text-gray-600 cursor-pointer">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="rounded" />
            Show inactive
          </label>
          <button onClick={openNew} className="btn-primary">+ Add Supplier</button>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="text-center py-16 text-gray-400">Loading...</div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400">
          <div className="text-5xl mb-3">🏭</div>
          <div className="text-lg font-medium">No suppliers yet</div>
          <div className="text-sm mt-1">Add your first supplier to get started</div>
          <button onClick={openNew} className="btn-primary mt-4">+ Add Supplier</button>
        </div>
      ) : (
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="text-left p-3 font-semibold text-gray-600">Name</th>
                <th className="text-left p-3 font-semibold text-gray-600">Contact</th>
                <th className="text-left p-3 font-semibold text-gray-600">Phone</th>
                <th className="text-left p-3 font-semibold text-gray-600">Email</th>
                <th className="text-center p-3 font-semibold text-gray-600">Lead Days</th>
                <th className="text-center p-3 font-semibold text-gray-600">Records</th>
                <th className="text-center p-3 font-semibold text-gray-600">Status</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => (
                <tr key={s.id} className={`border-t hover:bg-gray-50 ${!s.isActive ? 'opacity-50' : ''}`}>
                  <td className="p-3 font-semibold">{s.name}</td>
                  <td className="p-3 text-gray-600">{s.contact || '—'}</td>
                  <td className="p-3 text-gray-600">{s.phone || '—'}</td>
                  <td className="p-3 text-gray-600">{s.email || '—'}</td>
                  <td className="p-3 text-center">{s.leadDays}d</td>
                  <td className="p-3 text-center text-gray-500 text-xs">
                    {s._count.batches} batches · {s._count.purchaseOrders} orders
                  </td>
                  <td className="p-3 text-center">
                    <button
                      onClick={() => handleToggleActive(s)}
                      className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                        s.isActive ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                      }`}
                    >
                      {s.isActive ? 'Active' : 'Inactive'}
                    </button>
                  </td>
                  <td className="p-3">
                    <div className="flex gap-2 justify-end">
                      <button onClick={() => openEdit(s)} className="text-xs text-blue-600 hover:text-blue-800 font-medium">
                        Edit
                      </button>
                      <button
                        onClick={() => handleDelete(s)}
                        disabled={deleting === s.id}
                        className="text-xs text-red-500 hover:text-red-700 font-medium disabled:opacity-40"
                      >
                        {deleting === s.id ? '...' : 'Delete'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add / Edit Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
            <div className="p-5 border-b flex justify-between items-center">
              <h2 className="text-lg font-bold">{editing ? 'Edit Supplier' : 'Add Supplier'}</h2>
              <button onClick={() => setShowForm(false)} className="text-gray-400 hover:text-gray-600 text-2xl leading-none">×</button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-sm font-medium mb-1">Supplier Name *</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="input"
                  placeholder="e.g. MedPharma Distributors"
                  autoFocus
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1">Contact Person</label>
                  <input
                    value={form.contact}
                    onChange={(e) => setForm({ ...form, contact: e.target.value })}
                    className="input"
                    placeholder="Full name"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Phone</label>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="input"
                    placeholder="+27 11 000 0000"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1">Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="input"
                    placeholder="orders@supplier.com"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Lead Days</label>
                  <input
                    type="number"
                    value={form.leadDays}
                    onChange={(e) => setForm({ ...form, leadDays: parseInt(e.target.value) || 0 })}
                    className="input"
                    min={0}
                    placeholder="7"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Address</label>
                <input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="input"
                  placeholder="Street, City, Province"
                />
              </div>
            </div>
            <div className="p-5 border-t flex gap-3 justify-end">
              <button onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleSave} disabled={saving} className="btn-primary disabled:opacity-50">
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Supplier'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
