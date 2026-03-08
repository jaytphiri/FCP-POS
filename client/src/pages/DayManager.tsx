import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { useDaySessionStore } from '../store/daySessionStore';
import { useAuthStore } from '../store/authStore';
import api from '../services/api';
import { n } from '../utils/num';

export default function DayManager() {
  const { config } = useAuthStore();
  const {
    daySession, activeShift, isDayOpen, yesterdayClosed, today,
    fetchStatus, openDay, closeDay, startShift, closeShift, forceClosePrevious,
  } = useDaySessionStore();

  const [openFloat, setOpenFloat] = useState('');
  const [shiftFloat, setShiftFloat] = useState('');
  const [closeFloat, setCloseFloat] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [zReport, setZReport] = useState<any>(null);
  const [shiftReport, setShiftReport] = useState<any>(null);
  const [history, setHistory] = useState<any>(null);
  const [showHistory, setShowHistory] = useState(false);

  const currency = config?.currency.symbol || '$';

  useEffect(() => { fetchStatus(); }, []);

  const handleOpenDay = async () => {
    setLoading(true);
    try {
      await openDay();
      toast.success('Day opened successfully! You can now start selling.');
      setOpenFloat('');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to open day');
    } finally {
      setLoading(false);
    }
  };

  const handleCloseDay = async () => {
    if (!confirm('Are you sure you want to close the day? This will generate the Z-report and close all active shifts.')) return;
    setLoading(true);
    try {
      const result = await closeDay(closeNotes);
      setZReport(result.zReport);
      toast.success('Day closed successfully!');
      setCloseNotes('');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to close day');
    } finally {
      setLoading(false);
    }
  };

  const handleStartShift = async () => {
    setLoading(true);
    try {
      await startShift();
      toast.success('Shift started!');
      setShiftFloat('');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to start shift');
    } finally {
      setLoading(false);
    }
  };

  const handleCloseShift = async () => {
    const floatVal = parseFloat(closeFloat);
    if (isNaN(floatVal) || floatVal < 0) {
      toast.error('Please enter the cash amount in the till');
      return;
    }
    setLoading(true);
    try {
      const result = await closeShift(floatVal, closeNotes);
      setShiftReport(result.report);
      toast.success('Shift closed! Review your shift report.');
      setCloseFloat('');
      setCloseNotes('');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to close shift');
    } finally {
      setLoading(false);
    }
  };

  const handleForceClose = async () => {
    if (!confirm('Force close the previous unclosed day? This is an admin action.')) return;
    setLoading(true);
    try {
      await forceClosePrevious();
      toast.success('Previous day force-closed. You can now open today.');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to force close');
    } finally {
      setLoading(false);
    }
  };

  const loadHistory = async () => {
    try {
      const now = new Date();
      const fromDate = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
      const { data } = await api.get('/day-session/history', { params: { from: fromDate, to: today } });
      setHistory(data);
      setShowHistory(true);
    } catch {
      toast.error('Failed to load history');
    }
  };

  return (
    <div className="p-4 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold mb-4">Day Management</h1>
      <p className="text-sm text-gray-500 mb-6">Business Date: <span className="font-bold text-black">{today}</span></p>

      {/* ==================== DAY NOT OPEN — START OF DAY ==================== */}
      {!isDayOpen && (
        <div className="card border-2 border-blue-200 mb-6">
          <h2 className="text-xl font-bold text-blue-800 mb-2">Start of Day</h2>
          <p className="text-sm text-gray-600 mb-4">
            Open the register to begin selling. Enter the float amount (cash in the till for making change).
          </p>

          {!yesterdayClosed && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-4">
              <p className="text-red-700 font-medium">Yesterday's session was not closed!</p>
              <p className="text-red-600 text-sm mb-2">You must close the previous day before opening a new one.</p>
              <button
                onClick={handleForceClose}
                disabled={loading}
                className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-red-700"
              >
                {loading ? 'Closing...' : 'Force Close Previous Day'}
              </button>
            </div>
          )}

          {yesterdayClosed && (
            <div className="flex gap-3 items-end">
              <div className="flex-1">
                <label className="block text-sm font-medium mb-1">Opening Float ({currency})</label>
                <input
                  type="number" step="0.01" min="0"
                  value={openFloat}
                  onChange={(e) => setOpenFloat(e.target.value)}
                  className="input text-lg"
                  placeholder="Enter cash in till..."
                  autoFocus
                />
              </div>
              <button
                onClick={handleOpenDay}
                disabled={loading || !openFloat}
                className="btn-primary py-3 px-8 text-lg"
              >
                {loading ? 'Opening...' : 'Open Day'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================== DAY IS OPEN ==================== */}
      {isDayOpen && daySession && (
        <>
          {/* Day Status Card */}
          <div className="card border-2 border-green-200 mb-6">
            <div className="flex justify-between items-start">
              <div>
                <h2 className="text-xl font-bold text-green-800">Day is Open</h2>
                <p className="text-sm text-gray-500 mt-1">
                  Opened by {daySession.opener?.fullName} at {new Date(daySession.openedAt).toLocaleTimeString()}
                </p>
                <p className="text-sm text-gray-500">Opening Float: {currency}{n(daySession.openFloat).toFixed(2)}</p>
              </div>
              <span className="bg-green-100 text-green-800 px-3 py-1 rounded-full text-sm font-bold">OPEN</span>
            </div>
          </div>

          {/* Active Shifts */}
          {daySession.shifts && daySession.shifts.length > 0 && (
            <div className="card mb-6">
              <h3 className="text-lg font-bold mb-3">Shifts Today</h3>
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left p-2">Person</th>
                    <th className="text-left p-2">Started</th>
                    <th className="text-left p-2">Ended</th>
                    <th className="text-right p-2">Float In</th>
                    <th className="text-right p-2">Float Out</th>
                    <th className="text-center p-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {daySession.shifts.map((s: any) => (
                    <tr key={s.id} className="border-t">
                      <td className="p-2 font-medium">{s.user.fullName}</td>
                      <td className="p-2">{new Date(s.startedAt).toLocaleTimeString()}</td>
                      <td className="p-2">{s.endedAt ? new Date(s.endedAt).toLocaleTimeString() : '-'}</td>
                      <td className="p-2 text-right">{currency}{n(s.openFloat).toFixed(2)}</td>
                      <td className="p-2 text-right">{s.closeFloat != null ? `${currency}${n(s.closeFloat).toFixed(2)}` : '-'}</td>
                      <td className="p-2 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${s.status === 'ACTIVE' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>
                          {s.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Shift Actions */}
          <div className="grid grid-cols-2 gap-4 mb-6">
            {/* Start New Shift */}
            {!activeShift && (
              <div className="card border border-blue-100">
                <h3 className="text-md font-bold text-blue-800 mb-2">Start Your Shift</h3>
                <p className="text-xs text-gray-500 mb-3">You don't have an active shift. Start one to begin selling.</p>
                <div className="flex gap-2">
                  <input
                    type="number" step="0.01" min="0"
                    value={shiftFloat}
                    onChange={(e) => setShiftFloat(e.target.value)}
                    className="input flex-1"
                    placeholder="Float amount"
                  />
                  <button onClick={handleStartShift} disabled={loading || !shiftFloat} className="btn-primary text-sm">
                    Start Shift
                  </button>
                </div>
              </div>
            )}

            {/* Close Shift */}
            {activeShift && (
              <div className="card border border-orange-100">
                <h3 className="text-md font-bold text-orange-800 mb-2">Close Your Shift</h3>
                <p className="text-xs text-gray-500 mb-3">
                  Shift started at {new Date(activeShift.startedAt).toLocaleTimeString()} | Float: {currency}{n(activeShift.openFloat).toFixed(2)}
                </p>
                <div className="flex gap-2 mb-2">
                  <input
                    type="number" step="0.01" min="0"
                    value={closeFloat}
                    onChange={(e) => setCloseFloat(e.target.value)}
                    className="input flex-1"
                    placeholder="Cash in till now"
                  />
                  <button onClick={handleCloseShift} disabled={loading || !closeFloat} className="bg-orange-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-orange-700">
                    Close Shift
                  </button>
                </div>
                <input
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  className="input text-xs"
                  placeholder="Notes (optional)"
                />
              </div>
            )}

            {/* End of Day */}
            <div className="card border border-red-100">
              <h3 className="text-md font-bold text-red-800 mb-2">End of Day</h3>
              <p className="text-xs text-gray-500 mb-3">Close all sales for today and generate the Z-report.</p>
              <input
                value={closeNotes}
                onChange={(e) => setCloseNotes(e.target.value)}
                className="input text-xs mb-2"
                placeholder="Closing notes (optional)"
              />
              <button onClick={handleCloseDay} disabled={loading} className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-red-700 w-full">
                {loading ? 'Closing Day...' : 'Close Day & Generate Z-Report'}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Shift Report */}
      {shiftReport && (
        <div className="card border-2 border-orange-200 mb-6">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-lg font-bold text-orange-800">Shift Report</h3>
            <button onClick={() => window.print()} className="btn-secondary text-xs">Print</button>
          </div>
          <div className="grid grid-cols-3 gap-3 text-sm mb-3">
            <div><span className="text-gray-500">Cashier:</span> <span className="font-bold">{shiftReport.userName}</span></div>
            <div><span className="text-gray-500">Time In:</span> {new Date(shiftReport.startedAt).toLocaleTimeString()}</div>
            <div><span className="text-gray-500">Time Out:</span> {new Date(shiftReport.endedAt).toLocaleTimeString()}</div>
          </div>
          <div className="grid grid-cols-4 gap-3 mb-3">
            <div className="bg-gray-50 p-3 rounded"><div className="text-xs text-gray-500">Transactions</div><div className="text-xl font-bold">{shiftReport.transactionCount}</div></div>
            <div className="bg-gray-50 p-3 rounded"><div className="text-xs text-gray-500">Revenue</div><div className="text-xl font-bold">{currency}{n(shiftReport.totalRevenue).toFixed(2)}</div></div>
            <div className="bg-gray-50 p-3 rounded"><div className="text-xs text-gray-500">Cash Expected</div><div className="text-xl font-bold">{currency}{n(shiftReport.cashExpected).toFixed(2)}</div></div>
            <div className="bg-gray-50 p-3 rounded">
              <div className="text-xs text-gray-500">Cash Variance</div>
              <div className={`text-xl font-bold ${n(shiftReport.cashVariance) >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                {n(shiftReport.cashVariance) >= 0 ? '+' : ''}{currency}{n(shiftReport.cashVariance).toFixed(2)}
              </div>
            </div>
          </div>
          {Object.keys(shiftReport.paymentBreakdown || {}).length > 0 && (
            <div className="text-sm">
              <span className="font-medium">By Payment: </span>
              {Object.entries(shiftReport.paymentBreakdown).map(([method, info]: [string, any]) => (
                <span key={method} className="mr-3">{method}: {info.count} txn | {currency}{n(info.total).toFixed(2)}</span>
              ))}
            </div>
          )}
          <button onClick={() => setShiftReport(null)} className="text-xs text-gray-400 mt-2 hover:underline">Dismiss</button>
        </div>
      )}

      {/* Z-Report */}
      {zReport && (
        <div className="card border-2 border-green-200 mb-6" id="z-report">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-lg font-bold">Z-Report — {zReport.businessDate}</h3>
            <button onClick={() => window.print()} className="btn-secondary text-xs">Print Z-Report</button>
          </div>
          <div className="text-xs text-gray-500 mb-3">
            Opened: {new Date(zReport.openedAt).toLocaleTimeString()} | Closed: {new Date(zReport.closedAt).toLocaleTimeString()} | Float: {currency}{n(zReport.openFloat).toFixed(2)}
          </div>
          <div className="grid grid-cols-4 gap-3 mb-4">
            <div className="bg-blue-50 p-3 rounded"><div className="text-xs text-gray-500">Total Revenue</div><div className="text-xl font-bold">{currency}{n(zReport.totalRevenue).toFixed(2)}</div></div>
            <div className="bg-green-50 p-3 rounded"><div className="text-xs text-gray-500">Gross Profit</div><div className="text-xl font-bold text-green-600">{currency}{n(zReport.totalProfit).toFixed(2)}</div></div>
            <div className="bg-gray-50 p-3 rounded"><div className="text-xs text-gray-500">Transactions</div><div className="text-xl font-bold">{zReport.transactionCount}</div></div>
            <div className="bg-purple-50 p-3 rounded"><div className="text-xs text-gray-500">Gross Margin</div><div className="text-xl font-bold">{n(zReport.grossMargin).toFixed(1)}%</div></div>
          </div>
          <div className="grid grid-cols-3 gap-3 mb-4 text-sm">
            <div><span className="text-gray-500">Total Tax:</span> {currency}{n(zReport.totalTax).toFixed(2)}</div>
            <div><span className="text-gray-500">Total Discount:</span> {currency}{n(zReport.totalDiscount).toFixed(2)}</div>
            <div><span className="text-gray-500">Avg Transaction:</span> {currency}{n(zReport.averageTransaction).toFixed(2)}</div>
          </div>

          <h4 className="font-bold text-sm mt-3 mb-2">By Payment Method</h4>
          <div className="grid grid-cols-4 gap-2 mb-3">
            {Object.entries(zReport.paymentBreakdown || {}).map(([method, info]: [string, any]) => (
              <div key={method} className="bg-gray-50 p-2 rounded text-sm">
                <div className="text-xs text-gray-500">{method}</div>
                <div className="font-bold">{currency}{n(info.total).toFixed(2)}</div>
                <div className="text-xs text-gray-400">{info.count} txns</div>
              </div>
            ))}
          </div>

          <h4 className="font-bold text-sm mt-3 mb-2">By Cashier</h4>
          <table className="w-full text-sm">
            <thead className="bg-gray-50"><tr>
              <th className="text-left p-2">Cashier</th><th className="text-right p-2">Transactions</th><th className="text-right p-2">Total</th>
            </tr></thead>
            <tbody>
              {(zReport.cashierBreakdown || []).map((c: any) => (
                <tr key={c.name} className="border-t">
                  <td className="p-2">{c.name}</td>
                  <td className="p-2 text-right">{c.count}</td>
                  <td className="p-2 text-right font-bold">{currency}{n(c.total).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {zReport.shifts && zReport.shifts.length > 0 && (
            <>
              <h4 className="font-bold text-sm mt-3 mb-2">Shifts</h4>
              <table className="w-full text-sm">
                <thead className="bg-gray-50"><tr>
                  <th className="text-left p-2">Person</th><th className="text-left p-2">Time In</th>
                  <th className="text-left p-2">Time Out</th><th className="text-center p-2">Status</th>
                </tr></thead>
                <tbody>
                  {zReport.shifts.map((s: any, i: number) => (
                    <tr key={i} className="border-t">
                      <td className="p-2">{s.user}</td>
                      <td className="p-2">{new Date(s.startedAt).toLocaleTimeString()}</td>
                      <td className="p-2">{s.endedAt ? new Date(s.endedAt).toLocaleTimeString() : '-'}</td>
                      <td className="p-2 text-center"><span className={`text-xs px-2 py-0.5 rounded-full ${s.status === 'CLOSED' ? 'bg-gray-100' : 'bg-green-100'}`}>{s.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <button onClick={() => setZReport(null)} className="text-xs text-gray-400 mt-3 hover:underline">Dismiss</button>
        </div>
      )}

      {/* History Button */}
      <div className="flex gap-3">
        <button onClick={loadHistory} className="btn-secondary text-sm">View Day History (This Month)</button>
        <button onClick={fetchStatus} className="btn-secondary text-sm">Refresh Status</button>
      </div>

      {/* Day History */}
      {showHistory && history && (
        <div className="mt-6">
          {/* Monthly Totals */}
          {history.monthlyTotals && history.monthlyTotals.length > 0 && (
            <div className="card mb-4">
              <h3 className="text-lg font-bold mb-3">Monthly Totals</h3>
              <table className="w-full text-sm">
                <thead className="bg-gray-50"><tr>
                  <th className="text-left p-2">Month</th><th className="text-right p-2">Days Open</th>
                  <th className="text-right p-2">Transactions</th><th className="text-right p-2">Revenue</th>
                  <th className="text-right p-2">Profit</th>
                </tr></thead>
                <tbody>
                  {history.monthlyTotals.map((m: any) => (
                    <tr key={m.month} className="border-t">
                      <td className="p-2 font-medium">{m.month}</td>
                      <td className="p-2 text-right">{m.days}</td>
                      <td className="p-2 text-right">{m.transactions}</td>
                      <td className="p-2 text-right">{currency}{n(m.revenue).toFixed(2)}</td>
                      <td className="p-2 text-right text-green-600">{currency}{n(m.profit).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Individual Days */}
          <div className="card">
            <h3 className="text-lg font-bold mb-3">Daily Sessions</h3>
            <table className="w-full text-sm">
              <thead className="bg-gray-50"><tr>
                <th className="text-left p-2">Date</th><th className="text-left p-2">Opened By</th>
                <th className="text-left p-2">Time In</th><th className="text-left p-2">Time Out</th>
                <th className="text-right p-2">Float</th><th className="text-right p-2">Revenue</th>
                <th className="text-right p-2">Profit</th><th className="text-center p-2">Txns</th>
                <th className="text-center p-2">Status</th>
              </tr></thead>
              <tbody>
                {history.sessions.map((s: any) => (
                  <tr key={s.id} className="border-t">
                    <td className="p-2 font-medium">{s.businessDate}</td>
                    <td className="p-2">{s.opener?.fullName}</td>
                    <td className="p-2 text-xs">{new Date(s.openedAt).toLocaleTimeString()}</td>
                    <td className="p-2 text-xs">{s.closedAt ? new Date(s.closedAt).toLocaleTimeString() : '-'}</td>
                    <td className="p-2 text-right">{currency}{n(s.openFloat).toFixed(2)}</td>
                    <td className="p-2 text-right">{s.zReport ? `${currency}${n(s.zReport.totalRevenue).toFixed(2)}` : '-'}</td>
                    <td className="p-2 text-right text-green-600">{s.zReport ? `${currency}${n(s.zReport.totalProfit).toFixed(2)}` : '-'}</td>
                    <td className="p-2 text-center">{s.zReport?.transactionCount ?? '-'}</td>
                    <td className="p-2 text-center">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${s.status === 'OPEN' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>{s.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button onClick={() => setShowHistory(false)} className="text-xs text-gray-400 mt-2 hover:underline">Hide History</button>
        </div>
      )}
    </div>
  );
}
