import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { n } from '../utils/num';

export default function AdminUsers() {
  const { config } = useAuthStore();
  const [users, setUsers] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState({ username: '', password: '', fullName: '', role: 'OTC_CASHIER', branchId: '' });
  const [tab, setTab] = useState<'users' | 'branches'>('users');
  const [editingFloat, setEditingFloat] = useState<Record<string, string>>({});
  const currency = config?.currency.symbol || 'MK';

  const fetchUsers = async () => {
    const { data } = await api.get('/users');
    setUsers(data);
  };

  const fetchBranches = async () => {
    const { data } = await api.get('/branches');
    setBranches(data);
  };

  useEffect(() => { fetchUsers(); fetchBranches(); }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ username: '', password: '', fullName: '', role: 'OTC_CASHIER', branchId: branches[0]?.id || '' });
    setShowForm(true);
  };

  const openEdit = (u: any) => {
    setEditing(u);
    setForm({ username: u.username, password: '', fullName: u.fullName, role: u.role, branchId: u.branchId });
    setShowForm(true);
  };

  const handleSave = async () => {
    try {
      if (editing) {
        const payload: any = { fullName: form.fullName, role: form.role, branchId: form.branchId };
        if (form.password) payload.password = form.password;
        await api.put(`/users/${editing.id}`, payload);
        toast.success('User updated');
      } else {
        await api.post('/users', form);
        toast.success('User created');
      }
      setShowForm(false);
      fetchUsers();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to save');
    }
  };

  const toggleActive = async (u: any) => {
    await api.put(`/users/${u.id}`, { isActive: !u.isActive });
    toast.success(`User ${u.isActive ? 'deactivated' : 'activated'}`);
    fetchUsers();
  };

  const handleSaveFloat = async (branchId: string) => {
    const val = editingFloat[branchId];
    if (val === undefined) return;
    try {
      await api.put(`/branches/${branchId}`, { defaultFloat: parseFloat(val) });
      toast.success('Default float updated');
      fetchBranches();
      setEditingFloat((prev) => { const n = { ...prev }; delete n[branchId]; return n; });
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to update float');
    }
  };

  return (
    <div className="p-4 max-w-5xl mx-auto">
      {/* Tab Switcher */}
      <div className="flex gap-2 mb-4">
        <button onClick={() => setTab('users')}
          className={`px-4 py-2 rounded-lg font-medium text-sm ${tab === 'users' ? 'bg-pharmacy text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
          Users
        </button>
        <button onClick={() => setTab('branches')}
          className={`px-4 py-2 rounded-lg font-medium text-sm ${tab === 'branches' ? 'bg-pharmacy text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
          Branch Settings
        </button>
      </div>

      {/* Branch Settings Tab */}
      {tab === 'branches' && (
        <div>
          <h1 className="text-2xl font-bold mb-4">Branch Settings</h1>
          <div className="space-y-3">
            {branches.map((b) => (
              <div key={b.id} className="bg-white rounded-lg shadow-sm p-4 flex items-center justify-between">
                <div>
                  <div className="font-bold text-lg">{b.name}</div>
                  <div className="text-sm text-gray-500">{b.city} {b.address && `— ${b.address}`}</div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="text-xs text-gray-500 mb-1">Default Float</div>
                    {editingFloat[b.id] !== undefined ? (
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{currency}</span>
                        <input type="number" value={editingFloat[b.id]}
                          onChange={(e) => setEditingFloat({ ...editingFloat, [b.id]: e.target.value })}
                          className="input w-32 text-right" min={0} step="0.01" autoFocus />
                        <button onClick={() => handleSaveFloat(b.id)} className="btn-primary text-xs px-3 py-1">Save</button>
                        <button onClick={() => setEditingFloat((prev) => { const n = { ...prev }; delete n[b.id]; return n; })}
                          className="btn-secondary text-xs px-3 py-1">Cancel</button>
                      </div>
                    ) : (
                      <button onClick={() => setEditingFloat({ ...editingFloat, [b.id]: String(b.defaultFloat || 0) })}
                        className="text-lg font-bold text-pharmacy hover:underline">
                        {currency} {n(b.defaultFloat).toFixed(2)}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Users Tab */}
      {tab === 'users' && (<>
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-2xl font-bold">User Management</h1>
        <button onClick={openCreate} className="btn-primary">+ Add User</button>
      </div>

      <table className="w-full text-sm bg-white rounded-lg overflow-hidden shadow-sm">
        <thead className="bg-gray-50">
          <tr>
            <th className="text-left p-3">Username</th>
            <th className="text-left p-3">Full Name</th>
            <th className="text-left p-3">Role</th>
            <th className="text-left p-3">Branch</th>
            <th className="text-center p-3">Status</th>
            <th className="text-center p-3">Actions</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className="border-t hover:bg-gray-50">
              <td className="p-3 font-medium">{u.username}</td>
              <td className="p-3">{u.fullName}</td>
              <td className="p-3"><span className="badge-blue">{u.role}</span></td>
              <td className="p-3">{u.branch?.name}</td>
              <td className="p-3 text-center">
                <span className={u.isActive ? 'badge-green' : 'badge-red'}>
                  {u.isActive ? 'Active' : 'Inactive'}
                </span>
              </td>
              <td className="p-3 text-center space-x-2">
                <button onClick={() => openEdit(u)} className="text-blue-600 hover:underline text-xs">Edit</button>
                <button onClick={() => toggleActive(u)} className="text-yellow-600 hover:underline text-xs">
                  {u.isActive ? 'Deactivate' : 'Activate'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {showForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
            <h2 className="text-xl font-bold mb-4">{editing ? 'Edit' : 'New'} User</h2>
            <div className="space-y-3">
              {!editing && (
                <div>
                  <label className="block text-sm font-medium mb-1">Username</label>
                  <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className="input" />
                </div>
              )}
              <div>
                <label className="block text-sm font-medium mb-1">
                  {editing ? 'New Password (leave blank to keep)' : 'Password'}
                </label>
                <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="input" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Full Name</label>
                <input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="input" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Role</label>
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="input">
                  <option value="ADMIN">Admin</option>
                  <option value="PHARMACIST">Pharmacist</option>
                  <option value="OTC_CASHIER">OTC Cashier</option>
                  <option value="MANAGER">Manager</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Branch</label>
                <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="input">
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            </div>
            <div className="flex gap-3 justify-end mt-6">
              <button onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
              <button onClick={handleSave} className="btn-primary">Save</button>
            </div>
          </div>
        </div>
      )}
      </>)}
    </div>
  );
}
