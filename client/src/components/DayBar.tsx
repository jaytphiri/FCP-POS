import { useState } from 'react';
import toast from 'react-hot-toast';
import { useDaySessionStore } from '../store/daySessionStore';
import { useAuthStore } from '../store/authStore';

// PostgreSQL Decimal fields come back as strings — convert before .toFixed()
const n = (v: any): number => (v == null ? 0 : typeof v === 'number' ? v : parseFloat(v) || 0);

export default function DayBar() {
  const { config, user } = useAuthStore();
  const {
    isDayOpen, daySession, activeShift, yesterdayClosed,
    defaultFloat, openDay, closeDay, startShift, closeShift, forceClosePrevious, reopenDay,
  } = useDaySessionStore();

  const [loading, setLoading] = useState(false);
  const [showCloseShift, setShowCloseShift] = useState(false);
  const [showCloseDay, setShowCloseDay] = useState(false);
  const [showReopen, setShowReopen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [closeFloat, setCloseFloat] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [shiftReport, setShiftReport] = useState<any>(null);
  const [zReport, setZReport] = useState<any>(null);

  const isAdmin = user?.role === 'ADMIN';
  const currency = config?.currency.symbol || 'MK';

  const handleReopenDay = async () => {
    if (!reopenReason || reopenReason.length < 3) return toast.error('Enter a reason (at least 3 characters)');
    setLoading(true);
    try {
      await reopenDay(reopenReason);
      setShowReopen(false);
      setReopenReason('');
      toast.success('Day reopened by admin');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to reopen day');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenDay = async () => {
    setLoading(true);
    try {
      await openDay();
      toast.success('Day opened successfully!');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to open day');
    } finally {
      setLoading(false);
    }
  };

  const handleForceClose = async () => {
    setLoading(true);
    try {
      await forceClosePrevious();
      toast.success('Previous day force-closed');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to force close');
    } finally {
      setLoading(false);
    }
  };

  const handleStartShift = async () => {
    setLoading(true);
    try {
      await startShift();
      toast.success('Shift started!');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to start shift');
    } finally {
      setLoading(false);
    }
  };

  const handleCloseShift = async () => {
    if (!closeFloat) return toast.error('Enter the cash amount in till');
    setLoading(true);
    try {
      const result = await closeShift(parseFloat(closeFloat), closeNotes);
      setShiftReport(result.report);
      setShowCloseShift(false);
      setCloseFloat('');
      setCloseNotes('');
      toast.success('Shift closed');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to close shift');
    } finally {
      setLoading(false);
    }
  };

  const handleCloseDay = async () => {
    setLoading(true);
    try {
      const result = await closeDay(closeNotes);
      setZReport(result.zReport);
      setShowCloseDay(false);
      setCloseNotes('');
      toast.success('Day closed — Z-Report generated');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to close day');
    } finally {
      setLoading(false);
    }
  };

  // ===== DAY CLOSED STATE: Show Start of Day =====
  if (!isDayOpen) {
    return (
      <>
        <div className="bg-red-600 text-white px-4 py-2 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="font-bold text-sm">DAY CLOSED</span>
            <span className="text-xs text-red-200">Float: {currency} {n(defaultFloat).toFixed(2)}</span>
          </div>
          <div className="flex items-center gap-2">
            {!yesterdayClosed && (
              <button onClick={handleForceClose} disabled={loading}
                className="px-3 py-1 text-xs bg-yellow-500 hover:bg-yellow-400 text-black rounded font-medium">
                Force Close Previous Day
              </button>
            )}
            <button onClick={handleOpenDay} disabled={loading || !yesterdayClosed}
              className="px-4 py-1.5 bg-white text-red-600 hover:bg-red-50 rounded font-bold text-sm disabled:opacity-50">
              {loading ? 'Opening...' : 'Start of Day'}
            </button>
            {isAdmin && (
              <button onClick={() => setShowReopen(true)} disabled={loading}
                className="px-3 py-1 text-xs bg-orange-500 hover:bg-orange-400 text-white rounded font-medium">
                Admin: Reopen Day
              </button>
            )}
          </div>
        </div>
        {!yesterdayClosed && (
          <div className="bg-yellow-100 text-yellow-800 px-4 py-1 text-xs font-medium">
            Yesterday's session was not closed. Force close it before starting a new day.
          </div>
        )}

        {/* Admin Reopen Day Modal */}
        {showReopen && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 w-full max-w-md">
              <h3 className="text-lg font-bold mb-2 text-orange-600">Reopen Today's Session</h3>
              <p className="text-sm text-gray-600 mb-1">
                This will reopen today's closed session. All previous shifts and sales data are kept.
              </p>
              <p className="text-xs text-red-500 mb-3 font-medium">
                Admin-only action. This is logged in the audit trail.
              </p>
              <div>
                <label className="block text-sm font-medium mb-1">Reason (required)</label>
                <input type="text" value={reopenReason} onChange={(e) => setReopenReason(e.target.value)}
                  className="input" placeholder="e.g. Testing, late delivery received, correction needed..." autoFocus />
              </div>
              <div className="flex gap-2 mt-4">
                <button onClick={handleReopenDay} disabled={loading || reopenReason.length < 3}
                  className="btn-danger flex-1 disabled:opacity-50">{loading ? 'Reopening...' : 'Reopen Day'}</button>
                <button onClick={() => { setShowReopen(false); setReopenReason(''); }} className="btn-secondary flex-1">Cancel</button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  // ===== DAY OPEN STATE =====
  return (
    <>
      <div className="bg-green-700 text-white px-4 py-2 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <span className="font-bold text-sm">DAY OPEN</span>
          <span className="text-xs text-green-200">
            {daySession?.businessDate} | Opened by: {daySession?.opener?.fullName} | Float: {currency} {n(daySession?.openFloat).toFixed(2)}
          </span>
          {activeShift && (
            <span className="bg-green-500/30 px-2 py-0.5 rounded text-xs">
              Your shift active since {new Date(activeShift.startedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!activeShift && (
            <button onClick={handleStartShift} disabled={loading}
              className="px-3 py-1 text-xs bg-blue-500 hover:bg-blue-400 rounded font-medium">
              Start My Shift
            </button>
          )}
          {activeShift && (
            <button onClick={() => { setShowCloseShift(true); setShiftReport(null); }} disabled={loading}
              className="px-3 py-1 text-xs bg-yellow-500 hover:bg-yellow-400 text-black rounded font-medium">
              Close My Shift
            </button>
          )}
          <button onClick={() => { setShowCloseDay(true); setZReport(null); }} disabled={loading}
            className="px-3 py-1 text-xs bg-red-500 hover:bg-red-400 rounded font-medium">
            End of Day
          </button>
        </div>
      </div>

      {/* Close Shift Modal */}
      {showCloseShift && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <h3 className="text-lg font-bold mb-4">Close Your Shift</h3>
            <p className="text-sm text-gray-600 mb-3">
              Opening float was <strong>{currency} {n(activeShift?.openFloat).toFixed(2)}</strong>.
              Count the cash in your till and enter the total below.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium mb-1">Cash in Till ({currency})</label>
                <input type="number" value={closeFloat} onChange={(e) => setCloseFloat(e.target.value)}
                  className="input text-lg" placeholder="0.00" autoFocus min={0} step="0.01" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Notes (optional)</label>
                <input type="text" value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)}
                  className="input" placeholder="Any notes about this shift..." />
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button onClick={handleCloseShift} disabled={loading}
                className="btn-success flex-1">{loading ? 'Closing...' : 'Close Shift'}</button>
              <button onClick={() => setShowCloseShift(false)} className="btn-secondary flex-1">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Close Day Modal */}
      {showCloseDay && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <h3 className="text-lg font-bold mb-4 text-red-600">End of Day</h3>
            <p className="text-sm text-gray-600 mb-3">
              This will close the day, auto-close any active shifts, and generate the Z-Report.
            </p>
            <div>
              <label className="block text-sm font-medium mb-1">Close Notes (optional)</label>
              <input type="text" value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)}
                className="input" placeholder="Any notes about today..." />
            </div>
            <div className="flex gap-2 mt-4">
              <button onClick={handleCloseDay} disabled={loading}
                className="btn-danger flex-1">{loading ? 'Closing...' : 'Close Day'}</button>
              <button onClick={() => setShowCloseDay(false)} className="btn-secondary flex-1">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Shift Report Modal */}
      {shiftReport && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-lg max-h-[80vh] overflow-auto">
            <h3 className="text-lg font-bold mb-4">Shift Report — {shiftReport.userName}</h3>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span>Started:</span><span>{new Date(shiftReport.startedAt).toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Ended:</span><span>{new Date(shiftReport.endedAt).toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Transactions:</span><span>{shiftReport.transactionCount}</span></div>
              <div className="flex justify-between"><span>Revenue:</span><span>{currency} {n(shiftReport.totalRevenue).toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Profit:</span><span>{currency} {n(shiftReport.totalProfit).toFixed(2)}</span></div>
              <hr />
              <div className="flex justify-between"><span>Opening Float:</span><span>{currency} {n(shiftReport.openFloat).toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Cash Expected:</span><span>{currency} {n(shiftReport.cashExpected).toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Cash Counted:</span><span>{currency} {n(shiftReport.closeFloat).toFixed(2)}</span></div>
              <div className={`flex justify-between font-bold text-lg ${n(shiftReport.cashVariance) < 0 ? 'text-red-600' : n(shiftReport.cashVariance) > 0 ? 'text-blue-600' : 'text-green-600'}`}>
                <span>{n(shiftReport.cashVariance) < 0 ? 'SHORTAGE:' : n(shiftReport.cashVariance) > 0 ? 'OVERAGE:' : 'Balanced:'}</span>
                <span>{currency} {Math.abs(n(shiftReport.cashVariance)).toFixed(2)}</span>
              </div>
              {shiftReport.paymentBreakdown && (
                <>
                  <hr />
                  <div className="font-medium">Payment Breakdown:</div>
                  {Object.entries(shiftReport.paymentBreakdown).map(([method, info]: [string, any]) => (
                    <div key={method} className="flex justify-between text-gray-600">
                      <span>{method}:</span><span>{info.count} txns — {currency} {n(info.total).toFixed(2)}</span>
                    </div>
                  ))}
                </>
              )}
            </div>
            <button onClick={() => setShiftReport(null)} className="btn-primary w-full mt-4">Close</button>
          </div>
        </div>
      )}

      {/* Z-Report Modal */}
      {zReport && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-lg max-h-[80vh] overflow-auto">
            <h3 className="text-lg font-bold mb-4">Z-Report — {zReport.businessDate}</h3>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span>Opened:</span><span>{new Date(zReport.openedAt).toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Closed:</span><span>{new Date(zReport.closedAt).toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Opening Float:</span><span>{currency} {n(zReport.openFloat).toFixed(2)}</span></div>
              <hr />
              <div className="flex justify-between"><span>Transactions:</span><span>{zReport.transactionCount}</span></div>
              <div className="flex justify-between"><span>Revenue:</span><span>{currency} {n(zReport.totalRevenue).toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Tax:</span><span>{currency} {n(zReport.totalTax).toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Discounts:</span><span>{currency} {n(zReport.totalDiscount).toFixed(2)}</span></div>
              <div className="flex justify-between font-bold"><span>Profit:</span><span>{currency} {n(zReport.totalProfit).toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Margin:</span><span>{n(zReport.grossMargin).toFixed(1)}%</span></div>
              <div className="flex justify-between"><span>Avg Transaction:</span><span>{currency} {n(zReport.averageTransaction).toFixed(2)}</span></div>
              {zReport.paymentBreakdown && (
                <>
                  <hr />
                  <div className="font-medium">Payment Breakdown:</div>
                  {Object.entries(zReport.paymentBreakdown).map(([method, info]: [string, any]) => (
                    <div key={method} className="flex justify-between text-gray-600">
                      <span>{method}:</span><span>{info.count} txns — {currency} {n(info.total).toFixed(2)}</span>
                    </div>
                  ))}
                </>
              )}
              {zReport.cashierBreakdown && zReport.cashierBreakdown.length > 0 && (
                <>
                  <hr />
                  <div className="font-medium">By Cashier:</div>
                  {zReport.cashierBreakdown.map((c: any) => (
                    <div key={c.name} className="flex justify-between text-gray-600">
                      <span>{c.name}:</span><span>{c.count} txns — {currency} {n(c.total).toFixed(2)}</span>
                    </div>
                  ))}
                </>
              )}
              {zReport.shifts && zReport.shifts.length > 0 && (
                <>
                  <hr />
                  <div className="font-medium">Shifts:</div>
                  {zReport.shifts.map((s: any, i: number) => (
                    <div key={i} className="flex justify-between text-gray-600 text-xs">
                      <span>{s.user}</span>
                      <span>{new Date(s.startedAt).toLocaleTimeString()} — {s.endedAt ? new Date(s.endedAt).toLocaleTimeString() : 'Active'}</span>
                    </div>
                  ))}
                </>
              )}
            </div>
            <button onClick={() => setZReport(null)} className="btn-primary w-full mt-4">Close</button>
          </div>
        </div>
      )}
    </>
  );
}
