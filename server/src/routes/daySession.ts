import { Router, Response } from 'express';
import { body } from 'express-validator';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createAuditLog } from '../utils/audit';
import { AuthRequest } from '../types';

const router = Router();
router.use(authenticate);

// ==================== GET CURRENT DAY STATUS ====================
router.get('/current', async (req: AuthRequest, res: Response) => {
  try {
    const branchId = req.user!.branchId;
    const today = new Date().toISOString().slice(0, 10);

    // Get branch info including default float
    const branch = await prisma.branch.findUnique({ where: { id: branchId } });

    // Find today's session or the last open session
    const session = await prisma.daySession.findFirst({
      where: { branchId, status: 'OPEN' },
      include: {
        opener: { select: { fullName: true } },
        shifts: {
          include: { user: { select: { fullName: true, username: true } } },
          orderBy: { startedAt: 'desc' },
        },
      },
    });

    // Find the user's active shift
    const activeShift = session
      ? await prisma.shiftSession.findFirst({
          where: { daySessionId: session.id, userId: req.user!.id, status: 'ACTIVE' },
        })
      : null;

    // Check if yesterday was closed (for SOD validation)
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toISOString().slice(0, 10);

    const yesterdaySession = await prisma.daySession.findFirst({
      where: { branchId, businessDate: yesterdayStr },
    });

    const yesterdayClosed = !yesterdaySession || yesterdaySession.status === 'CLOSED';

    res.json({
      daySession: session,
      activeShift,
      today,
      yesterdayClosed,
      isDayOpen: !!session,
      defaultFloat: branch?.defaultFloat ?? 0,
    });
  } catch (error) {
    console.error('Day status error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== START OF DAY ====================
router.post('/open',
  async (req: AuthRequest, res: Response) => {
    try {
      const branchId = req.user!.branchId;
      const today = new Date().toISOString().slice(0, 10);

      // Get the branch default float (set by admin)
      const branch = await prisma.branch.findUnique({ where: { id: branchId } });
      const openFloat = branch?.defaultFloat ?? 0;

      // Check if there's already an open day
      const existingOpen = await prisma.daySession.findFirst({
        where: { branchId, status: 'OPEN' },
      });
      if (existingOpen) {
        return res.status(400).json({ error: 'A day session is already open. Close it before opening a new one.' });
      }

      // Check if yesterday was properly closed
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = yesterday.toISOString().slice(0, 10);

      const yesterdaySession = await prisma.daySession.findFirst({
        where: { branchId, businessDate: yesterdayStr },
      });

      if (yesterdaySession && yesterdaySession.status === 'OPEN') {
        return res.status(400).json({
          error: `Yesterday's session (${yesterdayStr}) is still open. Please close it first before starting a new day.`,
          unclosedDate: yesterdayStr,
        });
      }

      // Check if today already has a closed session (re-opening same day not allowed)
      const todaySession = await prisma.daySession.findFirst({
        where: { branchId, businessDate: today },
      });
      if (todaySession) {
        return res.status(400).json({ error: `Today's session (${today}) already exists and is ${todaySession.status}.` });
      }

      // Create the day session and the opener's shift using branch default float
      const session = await prisma.$transaction(async (tx) => {
        const day = await tx.daySession.create({
          data: {
            branchId,
            businessDate: today,
            openedBy: req.user!.id,
            openFloat,
          },
        });

        // Auto-create a shift for the person opening the day
        await tx.shiftSession.create({
          data: {
            daySessionId: day.id,
            userId: req.user!.id,
            openFloat,
          },
        });

        return day;
      });

      await createAuditLog({
        userId: req.user!.id,
        action: 'START_OF_DAY',
        entity: 'DaySession',
        entityId: session.id,
        metadata: { businessDate: today, openFloat },
      });

      res.status(201).json(session);
    } catch (error: any) {
      console.error('Start of day error:', error);
      if (error.code === 'P2002') {
        return res.status(400).json({ error: 'A session for this date already exists' });
      }
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== START SHIFT (for shift handover without closing day) ====================
router.post('/shift/start',
  async (req: AuthRequest, res: Response) => {
    try {
      const branchId = req.user!.branchId;

      // Get branch default float
      const branch = await prisma.branch.findUnique({ where: { id: branchId } });
      const openFloat = branch?.defaultFloat ?? 0;

      // Find the open day session
      const daySession = await prisma.daySession.findFirst({
        where: { branchId, status: 'OPEN' },
      });
      if (!daySession) {
        return res.status(400).json({ error: 'No open day session. Start of Day must be done first.' });
      }

      // Check if user already has an active shift
      const existingShift = await prisma.shiftSession.findFirst({
        where: { daySessionId: daySession.id, userId: req.user!.id, status: 'ACTIVE' },
      });
      if (existingShift) {
        return res.status(400).json({ error: 'You already have an active shift. Close it before starting a new one.' });
      }

      const shift = await prisma.shiftSession.create({
        data: {
          daySessionId: daySession.id,
          userId: req.user!.id,
          openFloat,
        },
      });

      await createAuditLog({
        userId: req.user!.id,
        action: 'START_SHIFT',
        entity: 'ShiftSession',
        entityId: shift.id,
      });

      res.status(201).json(shift);
    } catch (error) {
      console.error('Start shift error:', error);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== CLOSE SHIFT (without closing the day) ====================
router.post('/shift/close',
  validate([body('closeFloat').isFloat({ min: 0 })]),
  async (req: AuthRequest, res: Response) => {
    try {
      const branchId = req.user!.branchId;
      const { closeFloat, closeNotes } = req.body;

      const daySession = await prisma.daySession.findFirst({
        where: { branchId, status: 'OPEN' },
      });
      if (!daySession) {
        return res.status(400).json({ error: 'No open day session' });
      }

      const shift = await prisma.shiftSession.findFirst({
        where: { daySessionId: daySession.id, userId: req.user!.id, status: 'ACTIVE' },
      });
      if (!shift) {
        return res.status(400).json({ error: 'No active shift found for you' });
      }

      // Generate shift-level report
      const shiftSales = await prisma.sale.findMany({
        where: {
          branchId,
          cashierId: req.user!.id,
          status: 'COMPLETED',
          createdAt: { gte: shift.startedAt },
        },
        include: { items: true },
      });

      let shiftRevenue = 0;
      let shiftProfit = 0;
      const paymentBreakdown: Record<string, { count: number; total: number }> = {};

      for (const sale of shiftSales) {
        shiftRevenue += Number(sale.total);
        if (!paymentBreakdown[sale.paymentMethod]) paymentBreakdown[sale.paymentMethod] = { count: 0, total: 0 };
        paymentBreakdown[sale.paymentMethod].count++;
        paymentBreakdown[sale.paymentMethod].total += Number(sale.total);
        for (const item of sale.items) {
          shiftProfit += (Number(item.sellPrice) - Number(item.costPrice)) * item.qty - Number(item.discount);
        }
      }

      const shiftReport = {
        userId: req.user!.id,
        userName: req.user!.fullName,
        startedAt: shift.startedAt,
        endedAt: new Date(),
        openFloat: shift.openFloat,
        closeFloat: parseFloat(closeFloat),
        transactionCount: shiftSales.length,
        totalRevenue: shiftRevenue,
        totalProfit: shiftProfit,
        paymentBreakdown,
        cashExpected: Number(shift.openFloat) + (paymentBreakdown['CASH']?.total || 0),
        cashVariance: parseFloat(closeFloat) - (Number(shift.openFloat) + (paymentBreakdown['CASH']?.total || 0)),
      };

      const updatedShift = await prisma.shiftSession.update({
        where: { id: shift.id },
        data: {
          status: 'CLOSED',
          endedAt: new Date(),
          closeFloat: parseFloat(closeFloat),
          closeNotes: closeNotes || null,
          shiftReportData: JSON.stringify(shiftReport),
        },
      });

      await createAuditLog({
        userId: req.user!.id,
        action: 'CLOSE_SHIFT',
        entity: 'ShiftSession',
        entityId: shift.id,
        metadata: { revenue: shiftRevenue, transactions: shiftSales.length },
      });

      res.json({ shift: updatedShift, report: shiftReport });
    } catch (error) {
      console.error('Close shift error:', error);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== END OF DAY (Close day + generate Z-report) ====================
router.post('/close',
  requirePermission('sale:void'), // use a privileged permission for day close
  validate([body('closeNotes').optional().trim()]),
  async (req: AuthRequest, res: Response) => {
    try {
      const branchId = req.user!.branchId;
      const { closeNotes } = req.body;

      const daySession = await prisma.daySession.findFirst({
        where: { branchId, status: 'OPEN' },
        include: {
          shifts: {
            include: { user: { select: { fullName: true } } },
          },
        },
      });

      if (!daySession) {
        return res.status(400).json({ error: 'No open day session to close' });
      }

      // Close any remaining active shifts
      const activeShifts = daySession.shifts.filter((s) => s.status === 'ACTIVE');

      // Generate full Z-report for the day
      const daySales = await prisma.sale.findMany({
        where: {
          branchId,
          status: 'COMPLETED',
          createdAt: { gte: daySession.openedAt },
        },
        include: {
          items: true,
          cashier: { select: { fullName: true } },
        },
      });

      let totalRevenue = 0;
      let totalTax = 0;
      let totalDiscount = 0;
      let totalProfit = 0;
      const paymentBreakdown: Record<string, { count: number; total: number }> = {};
      const cashierBreakdown: Record<string, { name: string; count: number; total: number }> = {};

      for (const sale of daySales) {
        totalRevenue += Number(sale.total);
        totalTax += Number(sale.taxAmount);
        totalDiscount += Number(sale.discountTotal);

        // Payment method
        if (!paymentBreakdown[sale.paymentMethod]) paymentBreakdown[sale.paymentMethod] = { count: 0, total: 0 };
        paymentBreakdown[sale.paymentMethod].count++;
        paymentBreakdown[sale.paymentMethod].total += Number(sale.total);

        // Cashier
        if (!cashierBreakdown[sale.cashierId]) {
          cashierBreakdown[sale.cashierId] = { name: sale.cashier.fullName, count: 0, total: 0 };
        }
        cashierBreakdown[sale.cashierId].count++;
        cashierBreakdown[sale.cashierId].total += Number(sale.total);

        for (const item of sale.items) {
          totalProfit += (Number(item.sellPrice) - Number(item.costPrice)) * item.qty - Number(item.discount);
        }
      }

      const zReport = {
        businessDate: daySession.businessDate,
        openedAt: daySession.openedAt,
        closedAt: new Date(),
        openFloat: daySession.openFloat,
        transactionCount: daySales.length,
        totalRevenue,
        totalTax,
        totalDiscount,
        totalProfit,
        grossMargin: totalRevenue > 0 ? (totalProfit / totalRevenue * 100) : 0,
        averageTransaction: daySales.length > 0 ? totalRevenue / daySales.length : 0,
        paymentBreakdown,
        cashierBreakdown: Object.values(cashierBreakdown),
        shifts: daySession.shifts.map((s) => ({
          user: s.user.fullName,
          startedAt: s.startedAt,
          endedAt: s.endedAt,
          status: s.status,
          openFloat: s.openFloat,
          closeFloat: s.closeFloat,
        })),
      };

      await prisma.$transaction(async (tx) => {
        // Close active shifts
        for (const shift of activeShifts) {
          await tx.shiftSession.update({
            where: { id: shift.id },
            data: { status: 'CLOSED', endedAt: new Date(), closeNotes: 'Auto-closed on End of Day' },
          });
        }

        // Close the day
        await tx.daySession.update({
          where: { id: daySession.id },
          data: {
            status: 'CLOSED',
            closedBy: req.user!.id,
            closedAt: new Date(),
            closeNotes: closeNotes || null,
            zReportData: JSON.stringify(zReport),
          },
        });
      });

      await createAuditLog({
        userId: req.user!.id,
        action: 'END_OF_DAY',
        entity: 'DaySession',
        entityId: daySession.id,
        metadata: { businessDate: daySession.businessDate, revenue: totalRevenue, transactions: daySales.length },
      });

      res.json({ message: 'Day closed successfully', zReport });
    } catch (error) {
      console.error('End of day error:', error);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== FORCE CLOSE PREVIOUS DAY (admin only) ====================
router.post('/force-close-previous',
  requirePermission('sale:void'),
  async (req: AuthRequest, res: Response) => {
    try {
      const branchId = req.user!.branchId;

      // Find the last unclosed session
      const unclosed = await prisma.daySession.findFirst({
        where: { branchId, status: 'OPEN' },
        include: { shifts: true },
      });

      if (!unclosed) {
        return res.status(400).json({ error: 'No unclosed session found' });
      }

      await prisma.$transaction(async (tx) => {
        // Close active shifts
        for (const shift of unclosed.shifts.filter((s) => s.status === 'ACTIVE')) {
          await tx.shiftSession.update({
            where: { id: shift.id },
            data: { status: 'CLOSED', endedAt: new Date(), closeNotes: 'Force-closed by admin' },
          });
        }

        await tx.daySession.update({
          where: { id: unclosed.id },
          data: {
            status: 'CLOSED',
            closedBy: req.user!.id,
            closedAt: new Date(),
            closeNotes: 'Force-closed by admin to allow new day opening',
          },
        });
      });

      await createAuditLog({
        userId: req.user!.id,
        action: 'FORCE_CLOSE_DAY',
        entity: 'DaySession',
        entityId: unclosed.id,
        metadata: { businessDate: unclosed.businessDate },
      });

      res.json({ message: `Day ${unclosed.businessDate} force-closed` });
    } catch (error) {
      console.error('Force close error:', error);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== ADMIN: REOPEN CLOSED DAY (same-day only) ====================
router.post('/reopen',
  requirePermission('admin:manage'),
  body('reason').isString().isLength({ min: 3 }).withMessage('A reason is required (min 3 characters)'),
  validate,
  async (req: AuthRequest, res: Response) => {
    try {
      const branchId = req.user!.branchId;
      const today = new Date().toISOString().slice(0, 10);
      const { reason } = req.body;

      // Find today's closed session
      const closedSession = await prisma.daySession.findFirst({
        where: { branchId, businessDate: today, status: 'CLOSED' },
        include: { opener: { select: { fullName: true } }, shifts: true },
      });

      if (!closedSession) {
        return res.status(400).json({ error: 'No closed session found for today to reopen.' });
      }

      const branch = await prisma.branch.findUnique({ where: { id: branchId } });
      const openFloat = branch?.defaultFloat ?? 0;

      // Reopen the SAME session — keep all shifts and data intact
      const reopened = await prisma.$transaction(async (tx) => {
        // Set day session back to OPEN, clear close data, track reopen
        const updated = await tx.daySession.update({
          where: { id: closedSession.id },
          data: {
            status: 'OPEN',
            closedBy: null,
            closedAt: null,
            closeNotes: null,
            zReportData: undefined,
            reopenCount: (closedSession as any).reopenCount + 1,
            reopenReason: reason,
            reopenedBy: req.user!.id,
            reopenedAt: new Date(),
          },
          include: { opener: { select: { fullName: true } }, shifts: true },
        });

        // Start a new shift for the admin who reopened
        await tx.shiftSession.create({
          data: {
            daySessionId: closedSession.id,
            userId: req.user!.id,
            openFloat,
            status: 'OPEN',
          },
        });

        return updated;
      });

      await createAuditLog({
        userId: req.user!.id,
        action: 'REOPEN_DAY',
        entity: 'DaySession',
        entityId: closedSession.id,
        metadata: {
          businessDate: today,
          reason,
          reopenCount: (reopened as any).reopenCount,
          previousShiftsKept: closedSession.shifts.length,
        },
      });

      res.json({
        message: `Day ${today} reopened by admin (reopen #${(reopened as any).reopenCount})`,
        session: reopened,
      });
    } catch (error) {
      console.error('Reopen day error:', error);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== DAY SESSION HISTORY (for monthly reports) ====================
router.get('/history', requirePermission('report:sales'), async (req: AuthRequest, res: Response) => {
  try {
    const { from, to } = req.query as Record<string, string>;
    const branchId = req.user!.branchId;

    const where: any = { branchId };
    if (from) where.businessDate = { ...(where.businessDate || {}), gte: from };
    if (to) where.businessDate = { ...(where.businessDate || {}), lte: to };

    const sessions = await prisma.daySession.findMany({
      where,
      include: {
        opener: { select: { fullName: true } },
        closer: { select: { fullName: true } },
        shifts: {
          include: { user: { select: { fullName: true } } },
          orderBy: { startedAt: 'asc' },
        },
      },
      orderBy: { businessDate: 'desc' },
    });

    // Parse stored Z-report data for each closed session
    const enriched = sessions.map((s) => ({
      ...s,
      zReport: s.zReportData ? JSON.parse(String(s.zReportData)) : null,
    }));

    // Monthly totals
    const monthlyTotals: Record<string, {
      month: string; days: number; revenue: number; profit: number; transactions: number;
    }> = {};

    for (const s of enriched) {
      if (!s.zReport) continue;
      const month = s.businessDate.slice(0, 7); // YYYY-MM
      if (!monthlyTotals[month]) {
        monthlyTotals[month] = { month, days: 0, revenue: 0, profit: 0, transactions: 0 };
      }
      monthlyTotals[month].days++;
      monthlyTotals[month].revenue += s.zReport.totalRevenue || 0;
      monthlyTotals[month].profit += s.zReport.totalProfit || 0;
      monthlyTotals[month].transactions += s.zReport.transactionCount || 0;
    }

    res.json({
      sessions: enriched,
      monthlyTotals: Object.values(monthlyTotals).sort((a, b) => b.month.localeCompare(a.month)),
    });
  } catch (error) {
    console.error('Day session history error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
