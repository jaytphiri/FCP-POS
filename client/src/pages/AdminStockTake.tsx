import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';

export default function AdminStockTake() {
  const [sessions, setSessions] = useState<any[]>([]);
  const [counts, setCounts] = useState<any[]>([]);
  const [activeSession, setActiveSession] = useState<any>(null);
  const [variances, setVariances] = useState<any[] | null>(null);

  const fetchSessions = async () => {
    const { data } = await api.get('/stocktake/sessions');
    setSessions(data);
  };

  useEffect(() => { fetchSessions(); }, []);

  const initSession = async () => {
    try {
      const { data } = await api.post('/stocktake/sessions', { notes: '' });
      toast.success('Stock take session started');
      fetchSessions();
      loadCounts(data);
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to start');
    }
  };

  const loadCounts = async (session: any) => {
    setActiveSession(session);
    setVariances(null);
    const { data } = await api.get(`/stocktake/sessions/${session.id}/counts`);
    setCounts(data);
  };

  const updateCount = async (countId: string, countedQty: number) => {
    try {
      await api.put(`/stocktake/counts/${countId}`, { countedQty });
      // Update local state
      setCounts(counts.map((c) => (c.id === countId ? { ...c, countedQty, countedAt: new Date().toISOString() } : c)));
    } catch {
      toast.error('Failed to update count');
    }
  };

  const closeSession = async () => {
    if (!activeSession) return;
    if (!confirm('Close this stock take? This will apply variance adjustments.')) return;

    try {
      const { data } = await api.post(`/stocktake/sessions/${activeSession.id}/close`);
      toast.success(`Stock take closed. ${data.variances.length} variance(s) applied.`);
      setVariances(data.variances);
      fetchSessions();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to close');
    }
  };

  return (
    <div className="p-4 max-w-6xl mx-auto">
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-2xl font-bold">Stock Take</h1>
        <button onClick={initSession} className="btn-primary">Start New Stock Take</button>
      </div>

      {/* Sessions List */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        {sessions.map((s) => (
          <button
            key={s.id}
            onClick={() => loadCounts(s)}
            className={`card text-left hover:shadow-md transition ${activeSession?.id === s.id ? 'ring-2 ring-pharmacy' : ''}`}
          >
            <div className="flex justify-between">
              <span className={s.status === 'OPEN' ? 'badge-yellow' : 'badge-green'}>{s.status}</span>
              <span className="text-xs text-gray-400">{new Date(s.startedAt).toLocaleDateString()}</span>
            </div>
            <div className="text-sm mt-1">By: {s.user?.fullName}</div>
            {s.closedAt && <div className="text-xs text-gray-400">Closed: {new Date(s.closedAt).toLocaleString()}</div>}
          </button>
        ))}
        {sessions.length === 0 && <div className="text-gray-400 col-span-3 text-center py-4">No stock take sessions</div>}
      </div>

      {/* Count Sheet */}
      {activeSession && (
        <div className="card">
          <div className="flex justify-between items-center mb-3">
            <h2 className="font-bold">Count Sheet — {activeSession.status}</h2>
            {activeSession.status === 'OPEN' && (
              <button onClick={closeSession} className="btn-danger">Close Stock Take</button>
            )}
          </div>

          <div className="text-sm text-gray-500 mb-2">
            {counts.filter((c) => c.countedQty !== null).length} / {counts.length} items counted
          </div>

          <div className="overflow-auto max-h-[60vh]">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  <th className="text-left p-2">Product</th>
                  <th className="text-left p-2">SKU</th>
                  <th className="text-right p-2">Expected</th>
                  <th className="text-right p-2">Counted</th>
                  <th className="text-right p-2">Variance</th>
                  <th className="text-left p-2">Counted By</th>
                </tr>
              </thead>
              <tbody>
                {counts.map((c) => {
                  const variance = c.countedQty !== null ? c.countedQty - c.expectedQty : null;
                  return (
                    <tr key={c.id} className={`border-t ${variance !== null && variance !== 0 ? (variance > 0 ? 'bg-green-50' : 'bg-red-50') : ''}`}>
                      <td className="p-2">{c.product?.name}</td>
                      <td className="p-2 text-gray-500">{c.product?.sku}</td>
                      <td className="p-2 text-right">{c.expectedQty}</td>
                      <td className="p-2 text-right">
                        {activeSession.status === 'OPEN' ? (
                          <input
                            type="number"
                            value={c.countedQty ?? ''}
                            onChange={(e) => {
                              const val = e.target.value === '' ? null : parseInt(e.target.value);
                              setCounts(counts.map((cc) => cc.id === c.id ? { ...cc, countedQty: val } : cc));
                            }}
                            onBlur={(e) => {
                              if (e.target.value !== '') updateCount(c.id, parseInt(e.target.value));
                            }}
                            className="w-20 input text-sm text-center"
                            min={0}
                          />
                        ) : (
                          c.countedQty ?? '-'
                        )}
                      </td>
                      <td className={`p-2 text-right font-bold ${variance !== null && variance !== 0 ? (variance > 0 ? 'text-green-600' : 'text-red-600') : ''}`}>
                        {variance !== null ? (variance > 0 ? `+${variance}` : variance) : '-'}
                      </td>
                      <td className="p-2 text-xs text-gray-500">{c.counter?.fullName || '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Variance Report */}
      {variances && (
        <div className="card mt-4">
          <h2 className="font-bold mb-3 text-red-600">Variance Report</h2>
          {variances.length === 0 ? (
            <div className="text-green-600">No variances found — stock matches perfectly!</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="text-left p-2">Product ID</th>
                  <th className="text-right p-2">Expected</th>
                  <th className="text-right p-2">Counted</th>
                  <th className="text-right p-2">Variance</th>
                </tr>
              </thead>
              <tbody>
                {variances.map((v, i) => (
                  <tr key={i} className="border-t">
                    <td className="p-2">{v.productId}</td>
                    <td className="p-2 text-right">{v.expected}</td>
                    <td className="p-2 text-right">{v.counted}</td>
                    <td className={`p-2 text-right font-bold ${v.variance > 0 ? 'text-green-600' : 'text-red-600'}`}>
                      {v.variance > 0 ? '+' : ''}{v.variance}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
