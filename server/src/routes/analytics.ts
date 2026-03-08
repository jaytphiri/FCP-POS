/**
 * ANALYTICS API
 * Serves pre-computed pipeline data for the dashboard.
 * Heavy aggregation was already done by the nightly workers —
 * these routes are cache-first, DB-second, always fast.
 */
import { Router, Response } from 'express';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { AuthRequest } from '../types';
import { cacheGet, cacheSet } from '../utils/redis';
import { enqueueAnalytics, enqueueForecast } from '../queue/queues';
import { aggregateDailySales } from '../pipeline/salesAggregator';
import { runSmartStock } from '../pipeline/smartStock';

const router = Router();
router.use(authenticate);

// ── Dashboard KPI summary ─────────────────────────────────────────────────────
router.get('/dashboard-summary', requirePermission('report:sales'), async (req: AuthRequest, res: Response) => {
  try {
    const branchId = req.user!.branchId;
    const today    = new Date().toISOString().slice(0, 10);
    const cacheKey = `dashboard:${branchId}:summary:${today}`;

    const cached = await cacheGet(cacheKey);
    if (cached) return res.json(cached);

    // Today's snapshot (may not exist yet if day isn't closed — compute live)
    let todaySnap = await prisma.dailySalesSnapshot.findUnique({
      where: { branchId_date: { branchId, date: today } },
    });

    if (!todaySnap) {
      // Compute on-the-fly for today (light — only today's data)
      await aggregateDailySales(branchId, today);
      todaySnap = await prisma.dailySalesSnapshot.findUnique({
        where: { branchId_date: { branchId, date: today } },
      });
    }

    // 7-day trend (from snapshots)
    const trend = await prisma.dailySalesSnapshot.findMany({
      where: { branchId, date: { lte: today } },
      orderBy: { date: 'desc' },
      take: 7,
      select: {
        date: true, totalRevenue: true, totalProfit: true,
        transactionCount: true, grossMargin: true,
      },
    });

    // 30-day totals
    const thirtyAgo = new Date();
    thirtyAgo.setDate(thirtyAgo.getDate() - 30);
    const thirtyAgoStr = thirtyAgo.toISOString().slice(0, 10);

    const monthly = await prisma.dailySalesSnapshot.aggregate({
      where: { branchId, date: { gte: thirtyAgoStr, lte: today } },
      _sum: {
        totalRevenue: true, totalProfit: true, totalTax: true,
        transactionCount: true,
      },
    });

    // Smart reorder alerts count by urgency
    const alertCounts = await prisma.smartReorderAlert.groupBy({
      by: ['urgency'],
      where: { branchId, dismissed: false, resolvedAt: null },
      _count: { urgency: true },
    });

    const result = {
      today: todaySnap,
      trend: trend.reverse(),
      monthly: monthly._sum,
      alerts: Object.fromEntries(alertCounts.map((a) => [a.urgency, a._count.urgency])),
    };

    await cacheSet(cacheKey, result, 30); // 30 second cache
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Trend chart data (daily snapshots) ───────────────────────────────────────
router.get('/trend', requirePermission('report:sales'), async (req: AuthRequest, res: Response) => {
  try {
    const branchId = req.user!.branchId;
    const { from, to, groupBy = 'day' } = req.query as Record<string, string>;

    const cacheKey = `analytics:${branchId}:trend:${from}:${to}:${groupBy}`;
    const cached   = await cacheGet(cacheKey);
    if (cached) return res.json(cached);

    const where: any = { branchId };
    if (from) where.date = { ...where.date, gte: from };
    if (to)   where.date = { ...where.date, lte: to };

    const snapshots = await prisma.dailySalesSnapshot.findMany({
      where,
      orderBy: { date: 'asc' },
      select: {
        date: true, totalRevenue: true, totalProfit: true,
        totalCost: true, totalTax: true, transactionCount: true,
        grossMargin: true, avgTransaction: true,
        cashSales: true, cardSales: true, mobileSales: true, creditSales: true,
      },
    });

    // Group by week/month if requested
    let result = snapshots;
    if (groupBy === 'week' || groupBy === 'month') {
      const grouped: Record<string, typeof snapshots[0]> = {};
      for (const s of snapshots) {
        const key = groupBy === 'week'
          ? getWeekStart(s.date)
          : s.date.slice(0, 7);
        if (!grouped[key]) {
          grouped[key] = { ...s, date: key };
        } else {
          const g = grouped[key] as any;
          g.totalRevenue     = addDec(g.totalRevenue, s.totalRevenue);
          g.totalProfit      = addDec(g.totalProfit, s.totalProfit);
          g.totalCost        = addDec(g.totalCost, s.totalCost);
          g.totalTax         = addDec(g.totalTax, s.totalTax);
          g.transactionCount = (g.transactionCount as number) + (s.transactionCount as number);
          g.cashSales        = addDec(g.cashSales, s.cashSales);
          g.cardSales        = addDec(g.cardSales, s.cardSales);
          g.mobileSales      = addDec(g.mobileSales, s.mobileSales);
          g.creditSales      = addDec(g.creditSales, s.creditSales);
        }
      }
      result = Object.values(grouped) as any;
    }

    await cacheSet(cacheKey, result, 300);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Forecast data for a product ───────────────────────────────────────────────
router.get('/forecast/:productId', requirePermission('report:inventory'), async (req: AuthRequest, res: Response) => {
  try {
    const branchId  = req.user!.branchId;
    const productId = String(req.params.productId);
    const today     = new Date().toISOString().slice(0, 10);
    const cacheKey  = `analytics:${branchId}:forecast:${productId}`;

    const cached = await cacheGet(cacheKey);
    if (cached) return res.json(cached);

    const forecast = await prisma.productForecast.findUnique({
      where: { productId_branchId_forecastDate: { productId, branchId, forecastDate: today } },
    });

    // Historical velocity (last 30 days) for the chart
    const thirtyAgo = new Date();
    thirtyAgo.setDate(thirtyAgo.getDate() - 30);
    const velocity = await prisma.productVelocity.findMany({
      where: {
        productId, branchId,
        date: { gte: thirtyAgo.toISOString().slice(0, 10) },
      },
      orderBy: { date: 'asc' },
      select: { date: true, qtySold: true, revenue: true },
    });

    const result = { forecast, velocity };
    await cacheSet(cacheKey, result, 600);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Smart reorder alerts ──────────────────────────────────────────────────────
router.get('/smart-stock', requirePermission('report:inventory'), async (req: AuthRequest, res: Response) => {
  try {
    const branchId = req.user!.branchId;
    const { urgency } = req.query as Record<string, string>;

    const alerts = await prisma.smartReorderAlert.findMany({
      where: {
        branchId,
        dismissed: false,
        resolvedAt: null,
        ...(urgency ? { urgency } : {}),
      },
      include: {
        product: { select: { name: true, sku: true, unit: true } },
        supplier: { select: { name: true, phone: true, email: true } },
      },
      orderBy: [
        { urgency: 'asc' }, // CRITICAL < HIGH < LOW < MEDIUM alphabetically — sort below
        { daysUntilStockout: 'asc' },
      ],
    });

    // Re-sort by urgency priority
    const priority: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    alerts.sort((a, b) => (priority[a.urgency] ?? 9) - (priority[b.urgency] ?? 9));

    res.json(alerts);
  } catch (err: any) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Dismiss a smart stock alert ───────────────────────────────────────────────
router.post('/smart-stock/:id/dismiss', requirePermission('report:inventory'), async (req: AuthRequest, res: Response) => {
  try {
    await prisma.smartReorderAlert.update({
      where: { id: String(req.params.id) },
      data: { dismissed: true, dismissedAt: new Date(), dismissedBy: req.user!.id },
    });
    res.json({ message: 'Alert dismissed' });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Hourly heatmap for today ──────────────────────────────────────────────────
router.get('/hourly-heatmap', requirePermission('report:sales'), async (req: AuthRequest, res: Response) => {
  try {
    const branchId = req.user!.branchId;
    const today    = new Date().toISOString().slice(0, 10);

    const snap = await prisma.dailySalesSnapshot.findUnique({
      where: { branchId_date: { branchId, date: today } },
      select: { hourlyBreakdown: true },
    });

    res.json(snap?.hourlyBreakdown ?? []);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Top products (from velocity table — no full scan) ────────────────────────
router.get('/top-products', requirePermission('report:sales'), async (req: AuthRequest, res: Response) => {
  try {
    const branchId = req.user!.branchId;
    const { from, to, limit = '20' } = req.query as Record<string, string>;
    const cacheKey = `analytics:${branchId}:top:${from}:${to}:${limit}`;

    const cached = await cacheGet(cacheKey);
    if (cached) return res.json(cached);

    const today = new Date().toISOString().slice(0, 10);
    const fromDate = from ?? new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const toDate   = to ?? today;

    // Use velocity table — no need to scan sale_items
    const velocity = await prisma.productVelocity.groupBy({
      by: ['productId'],
      where: { branchId, date: { gte: fromDate, lte: toDate } },
      _sum: { qtySold: true, revenue: true, profit: true },
      orderBy: { _sum: { revenue: 'desc' } },
      take: parseInt(limit),
    });

    const productIds = velocity.map((v) => v.productId);
    const products   = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, sku: true },
    });
    const nameMap = new Map(products.map((p) => [p.id, p]));

    const result = velocity.map((v) => ({
      productId: v.productId,
      name: nameMap.get(v.productId)?.name ?? v.productId,
      sku:  nameMap.get(v.productId)?.sku  ?? '',
      qtySold:  v._sum.qtySold  ?? 0,
      revenue:  v._sum.revenue  ?? 0,
      profit:   v._sum.profit   ?? 0,
    }));

    await cacheSet(cacheKey, result, 300);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Manual trigger: recompute analytics for a specific date ──────────────────
router.post('/recompute', requirePermission('report:audit'), async (req: AuthRequest, res: Response) => {
  try {
    const branchId = req.user!.branchId;
    const { date } = req.body;
    if (!date) return res.status(400).json({ error: 'date required (YYYY-MM-DD)' });

    await enqueueAnalytics(branchId, date);
    await enqueueForecast(branchId, date);

    res.json({ message: `Analytics and forecast jobs queued for ${date}` });
  } catch (err: any) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Manual trigger: refresh smart stock now ──────────────────────────────────
router.post('/smart-stock/refresh', requirePermission('report:inventory'), async (req: AuthRequest, res: Response) => {
  try {
    const branchId = req.user!.branchId;
    const generated = await runSmartStock(branchId);
    res.json({ message: 'Smart stock refreshed', generated });
  } catch (err: any) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function getWeekStart(dateStr: string): string {
  const d = new Date(dateStr);
  d.setDate(d.getDate() - d.getDay());
  return d.toISOString().slice(0, 10);
}

function addDec(a: any, b: any): any {
  return (parseFloat(String(a ?? 0)) + parseFloat(String(b ?? 0))).toFixed(2);
}

export default router;
