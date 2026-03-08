import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../services/api';
import { getSocket } from '../services/socket';
import { DispenseOrder } from '../types';
import { n } from '../utils/num';

export default function DispensePage() {
  const [orders, setOrders] = useState<DispenseOrder[]>([]);
  const [filter, setFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const fetchOrders = useCallback(async () => {
    try {
      const params: any = { limit: 100 };
      if (filter) params.status = filter;
      const { data } = await api.get('/dispense', { params });
      setOrders(data.data);
    } catch {
      toast.error('Failed to load orders');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    fetchOrders();
    const socket = getSocket();
    if (socket) {
      socket.on('dispense:completed', () => fetchOrders());
      return () => { socket.off('dispense:completed'); };
    }
  }, [fetchOrders]);

  const sendToOTC = async (id: string) => {
    try {
      await api.post(`/dispense/${id}/send`);
      toast.success('Order sent to OTC');
      fetchOrders();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to send');
    }
  };

  const cancelOrder = async (id: string) => {
    if (!confirm('Cancel this order?')) return;
    try {
      await api.post(`/dispense/${id}/cancel`);
      toast.success('Order cancelled');
      fetchOrders();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to cancel');
    }
  };

  const statusColor: Record<string, string> = {
    DRAFT: 'badge-gray',
    SENT_TO_OTC: 'badge-yellow',
    COMPLETED: 'badge-green',
    CANCELLED: 'badge-red',
  };

  return (
    <div className="p-4 max-w-6xl mx-auto">
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-2xl font-bold">Dispense Orders</h1>
        <Link to="/dispense/new" className="btn-primary">
          + New Prescription
        </Link>
      </div>

      {/* Filters */}
      <div className="flex gap-2 mb-4">
        {['', 'DRAFT', 'SENT_TO_OTC', 'COMPLETED', 'CANCELLED'].map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              filter === s ? 'bg-pharmacy text-white' : 'bg-gray-100 hover:bg-gray-200'
            }`}
          >
            {s || 'All'}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-center py-8 text-gray-400">Loading...</div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <div key={order.id} className="card">
              <div className="flex justify-between items-start">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{order.orderNumber}</span>
                    <span className={statusColor[order.status]}>{order.status.replace('_', ' ')}</span>
                  </div>
                  <div className="text-sm text-gray-600 mt-1">
                    Patient: <span className="font-medium">{order.patientName}</span>
                    {order.patientPhone && ` | ${order.patientPhone}`}
                    {order.prescriberName && ` | Dr: ${order.prescriberName}`}
                  </div>
                  <div className="text-xs text-gray-400">
                    By {order.pharmacist.fullName} | {new Date(order.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex gap-2">
                  {order.status === 'DRAFT' && (
                    <>
                      <Link to={`/dispense/${order.id}/edit`} className="btn-secondary text-sm">Edit</Link>
                      <button onClick={() => sendToOTC(order.id)} className="btn-primary text-sm">Send to OTC</button>
                      <button onClick={() => cancelOrder(order.id)} className="btn-danger text-sm">Cancel</button>
                    </>
                  )}
                  {order.status === 'SENT_TO_OTC' && (
                    <button onClick={() => cancelOrder(order.id)} className="btn-danger text-sm">Cancel</button>
                  )}
                </div>
              </div>

              {/* Items */}
              <div className="mt-2 border-t pt-2">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-gray-500 text-xs">
                      <th className="text-left">Product</th>
                      <th className="text-right">Qty Req</th>
                      <th className="text-right">Qty Filled</th>
                      <th className="text-right">Price</th>
                      <th className="text-left">Dosage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.items.map((item) => (
                      <tr key={item.id}>
                        <td>{item.product.name}</td>
                        <td className="text-right">{item.qtyRequested}</td>
                        <td className="text-right">{item.qtyFulfilled}</td>
                        <td className="text-right">{n(item.lockedPrice).toFixed(2)}</td>
                        <td className="text-xs text-gray-500">{item.dosageInstructions || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          {orders.length === 0 && (
            <div className="text-center py-8 text-gray-400">No orders found</div>
          )}
        </div>
      )}
    </div>
  );
}
