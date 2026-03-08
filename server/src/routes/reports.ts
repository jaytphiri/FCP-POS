/**
 * REPORTS API — DB-level aggregation only.
 * No more loading all records into Node.js memory.
 * Heavy lifting is done in SQL via Prisma groupBy / aggregate / raw.
 */
import { Router, Response } from 'express';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { AuthRequest } from '../types';
import { cacheGet, cacheSet } from '../utils/redis';

const router = Router();
router.use(authenticate);

function n(v: any): number {
  if (v == null) return 0;
  return typeof v === 'number' ? v : parseFloat(v.toString());
}

function dateRange(from?: string, to?: string) {
  const filter: any = {};
  if (from) filter.gte = new Date(from);
  if (to)   filter.lte = new Date(`${to}T23:59:59`);
  return Object.keys(filter).length ? filter : undefined;
}

// ── Sales summary (uses pre-aggregated snapshots — sub-millisecond) ──────────
router.get('/sales-summary', requirePermission('report:sales'), async (req: AuthRequest, res: Response) => {
  try {
    const { from, to, groupBy = 'day' } = req.query as Record<string, string>;
    const branchId = req.user!.branchId;
    const cacheKey = `reports:${branchId}:summary:${from}:${to}:${groupBy}`;

    const cached = await cacheGet(cacheKey);
    if (cached) return res.json(cached);

    const where: any = { branchId };
    if (from) where.date = { ...where.date, gte: from };
    if (to)   where.date = { ...where.date, lte: to };

    const snapshots = await prisma.dailySalesSnapshot.findMany({
      where,
      orderBy: { date: 'asc' },
      select: {
        date: true, totalRevenue: true, totalProfit: true, totalTax: true,
        totalDiscount: true, transactionCount: true, grossMargin: true,
        avgTransaction: true, cashSales: true, cardSales: true,
        mobileSales: true, creditSales: true,
      },
    });

    // Client-side grouping only for week/month (snapshot table is already per-day)
    let summary = snapshots as any[];
    if (groupBy === 'week' || groupBy === 'month') {
      const grouped: Record<string, any> = {};
      for (const s of snapshots) {
        const key = groupBy === 'month' ? s.date.slice(0, 7) : weekStart(s.date);
        if (!grouped[key]) {
          grouped[key] = { period: key, transactions: 0, revenue: 0, profit: 0, tax: 0 };
        }
        grouped[key].transactions += s.transactionCount;
        grouped[key].revenue     += n(s.totalRevenue);
        grouped[key].profit      += n(s.totalProfit);
        grouped[key].tax         += n(s.totalTax);
      }
      summary = Object.values(grouped);
    } else {
      summary = snapshots.map((s) => ({
        period: s.date,
        transactions: s.transactionCount,
        revenue: n(s.totalRevenue),
        profit:  n(s.totalProfit),
        tax:     n(s.totalTax),
      }));
    }

    // Totals via DB aggregate — one query, no memory scan
    const agg = await prisma.dailySalesSnapshot.aggregate({
      where,
      _sum: {
        totalRevenue: true, totalProfit: true, totalTax: true,
        totalDiscount: true, transactionCount: true,
      },
    });

    const totalRevenue = n(agg._sum.totalRevenue);
    const result = {
      summary,
      totals: {
        totalRevenue,
        totalTax:          n(agg._sum.totalTax),
        totalProfit:       n(agg._sum.totalProfit),
        totalTransactions: agg._sum.transactionCount ?? 0,
        averageTransaction: (agg._sum.transactionCount ?? 0) > 0
          ? totalRevenue / (agg._sum.transactionCount ?? 1) : 0,
      },
    };

    await cacheSet(cacheKey, result, 300);
    res.json(result);
  } catch (err) {
    console.error('Sales summary error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Top sellers (uses velocity table — no sale_items scan) ───────────────────
router.get('/top-sellers', requirePermission('report:sales'), async (req: AuthRequest, res: Response) => {
  try {
    const { from, to, limit = '20' } = req.query as Record<string, string>;
    const branchId = req.user!.branchId;
    const cacheKey = `reports:${branchId}:top:${from}:${to}:${limit}`;

    const cached = await cacheGet(cacheKey);
    if (cached) return res.json(cached);

    const where: any = { branchId };
    if (from) where.date = { ...where.date, gte: from };
    if (to)   where.date = { ...where.date, lte: to };

    const velocity = await prisma.productVelocity.groupBy({
      by: ['productId'],
      where,
      _sum: { qtySold: true, revenue: true, profit: true },
      orderBy: { _sum: { revenue: 'desc' } },
      take: parseInt(limit),
    });

    const ids      = velocity.map((v) => v.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, sku: true },
    });
    const nameMap = new Map(products.map((p) => [p.id, p]));

    const result = velocity.map((v) => ({
      productId: v.productId,
      name:      nameMap.get(v.productId)?.name ?? '',
      sku:       nameMap.get(v.productId)?.sku  ?? '',
      qtySold:   v._sum.qtySold  ?? 0,
      revenue:   n(v._sum.revenue),
      profit:    n(v._sum.profit),
    }));

    await cacheSet(cacheKey, result, 300);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Slow/dormant sellers ──────────────────────────────────────────────────────
router.get('/slow-sellers', requirePermission('report:inventory'), async (req: AuthRequest, res: Response) => {
  try {
    const { sinceDays = '30', limit = '50' } = req.query as Record<string, string>;
    const branchId  = req.user!.branchId;
    const sinceDate = new Date();
    sinceDate.setDate(sinceDate.getDate() - parseInt(sinceDays));
    const sinceDateStr = sinceDate.toISOString().slice(0, 10);

    // Products sold in the period — from velocity table (fast)
    const soldIds = await prisma.productVelocity.findMany({
      where: { branchId, date: { gte: sinceDateStr }, qtySold: { gt: 0 } },
      select: { productId: true },
      distinct: ['productId'],
    });
    const soldSet = new Set(soldIds.map((s) => s.productId));

    // Products with stock that haven't sold
    const batches = await prisma.productBatch.groupBy({
      by: ['productId'],
      where: { branchId, qtyOnHand: { gt: 0 } },
      _sum: { qtyOnHand: true },
      having: { qtyOnHand: { _sum: { gt: 0 } } },
    });

    const unsoldBatches = batches.filter((b) => !soldSet.has(b.productId));
    const unsoldIds = unsoldBatches.map((b) => b.productId).slice(0, parseInt(limit));

    const products = await prisma.product.findMany({
      where: { id: { in: unsoldIds }, isActive: true },
      select: { id: true, name: true, sku: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    // Avg cost per product for stock value
    const costData = await prisma.productBatch.groupBy({
      by: ['productId'],
      where: { branchId, productId: { in: unsoldIds }, qtyOnHand: { gt: 0 } },
      _avg: { costPrice: true },
      _sum: { qtyOnHand: true },
    });
    const costMap = new Map(costData.map((c) => [c.productId, c]));

    const result = unsoldIds
      .map((id) => {
        const p   = productMap.get(id);
        const c   = costMap.get(id);
        const qty = c?._sum.qtyOnHand ?? 0;
        return {
          productId:  id,
          name:       p?.name ?? id,
          sku:        p?.sku  ?? '',
          totalStock: qty,
          stockValue: qty * n(c?._avg.costPrice),
        };
      })
      .sort((a, b) => b.stockValue - a.stockValue);

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Sales by category ─────────────────────────────────────────────────────────
router.get('/sales-by-category', requirePermission('report:sales'), async (req: AuthRequest, res: Response) => {
  try {
    const { from, to } = req.query as Record<string, string>;
    const branchId = req.user!.branchId;
    const cacheKey = `reports:${branchId}:by-cat:${from}:${to}`;

    const cached = await cacheGet(cacheKey);
    if (cached) return res.json(cached);

    const saleWhere: any = { sale: { branchId, status: 'COMPLETED' } };
    const cr = dateRange(from, to);
    if (cr) saleWhere.sale.createdAt = cr;

    // Paginate to avoid loading millions of rows
    const PAGE_SIZE = 500;
    let skip = 0;
    const catMap: Record<string, { name: string; qtySold: number; revenue: number; cost: number; profit: number }> = {};

    while (true) {
      const items = await prisma.saleItem.findMany({
        where: saleWhere,
        include: { product: { include: { category: { select: { name: true } } } } },
        take: PAGE_SIZE, skip,
      });
      if (items.length === 0) break;

      for (const item of items) {
        const cat = item.product.category?.name ?? 'Uncategorized';
        if (!catMap[cat]) catMap[cat] = { name: cat, qtySold: 0, revenue: 0, cost: 0, profit: 0 };
        catMap[cat].qtySold  += item.qty;
        catMap[cat].revenue  += n(item.lineTotal);
        catMap[cat].cost     += n(item.costPrice) * item.qty;
        catMap[cat].profit   += (n(item.sellPrice) - n(item.costPrice)) * item.qty - n(item.discount);
      }

      skip += PAGE_SIZE;
      if (items.length < PAGE_SIZE) break;
    }

    const result = Object.values(catMap).sort((a, b) => b.revenue - a.revenue);
    await cacheSet(cacheKey, result, 300);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Financial overview (uses snapshot + aggregate — no full scan) ─────────────
router.get('/financial-overview', requirePermission('report:sales'), async (req: AuthRequest, res: Response) => {
  try {
    const { from, to } = req.query as Record<string, string>;
    const branchId  = req.user!.branchId;
    const cacheKey  = `reports:${branchId}:fin-overview:${from}:${to}`;

    const cached = await cacheGet(cacheKey);
    if (cached) return res.json(cached);

    const snapWhere: any = { branchId };
    if (from) snapWhere.date = { ...snapWhere.date, gte: from };
    if (to)   snapWhere.date = { ...snapWhere.date, lte: to?.slice(0, 10) };

    // Aggregate from snapshots — one DB query
    const agg = await prisma.dailySalesSnapshot.aggregate({
      where: snapWhere,
      _sum: {
        totalRevenue: true, totalCost: true, totalProfit: true,
        totalTax: true, totalDiscount: true, transactionCount: true,
        cashSales: true, cardSales: true, mobileSales: true, creditSales: true,
      },
    });

    const totalRevenue = n(agg._sum.totalRevenue);
    const totalCost    = n(agg._sum.totalCost);
    const totalProfit  = n(agg._sum.totalProfit);
    const grossMargin  = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

    // Inventory values — one aggregate query
    const invAgg = await prisma.productBatch.aggregate({
      where: { branchId, qtyOnHand: { gt: 0 } },
      _sum: { qtyOnHand: true },
    });

    // Use raw for cost × qty and retail × qty (efficient)
    const invCostRows = await prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT COALESCE(SUM(qty_on_hand * cost_price), 0) AS total
      FROM product_batches WHERE branch_id = ${branchId} AND qty_on_hand > 0
    `;
    const invRetailRows = await prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT COALESCE(SUM(pb.qty_on_hand * p.default_sell_price), 0) AS total
      FROM product_batches pb
      JOIN products p ON p.id = pb.product_id
      WHERE pb.branch_id = ${branchId} AND pb.qty_on_hand > 0
    `;

    const result = {
      salesMetrics: {
        totalRevenue,
        totalCostOfGoods: totalCost,
        grossProfit:  totalProfit,
        grossMargin:  parseFloat(grossMargin.toFixed(2)),
        totalTax:     n(agg._sum.totalTax),
        totalDiscount: n(agg._sum.totalDiscount),
        transactionCount: agg._sum.transactionCount ?? 0,
        averageTransaction: (agg._sum.transactionCount ?? 0) > 0
          ? totalRevenue / (agg._sum.transactionCount ?? 1) : 0,
        paymentMix: {
          cash:   n(agg._sum.cashSales),
          card:   n(agg._sum.cardSales),
          mobile: n(agg._sum.mobileSales),
          credit: n(agg._sum.creditSales),
        },
      },
      inventory: {
        costValue:       Number(invCostRows[0]?.total ?? 0),
        retailValue:     Number(invRetailRows[0]?.total ?? 0),
        potentialProfit: Number(invRetailRows[0]?.total ?? 0) - Number(invCostRows[0]?.total ?? 0),
        totalUnits:      invAgg._sum.qtyOnHand ?? 0,
      },
    };

    await cacheSet(cacheKey, result, 300);
    res.json(result);
  } catch (err) {
    console.error('Financial overview error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Expiry report ─────────────────────────────────────────────────────────────
router.get('/expiry-report', requirePermission('report:inventory'), async (req: AuthRequest, res: Response) => {
  try {
    const { alertDays = '90' } = req.query as Record<string, string>;
    const branchId  = req.user!.branchId;
    const alertDate = new Date();
    alertDate.setDate(alertDate.getDate() + parseInt(alertDays));
    const now = new Date();

    const batches = await prisma.productBatch.findMany({
      where: { branchId, qtyOnHand: { gt: 0 }, expiryDate: { not: null, lte: alertDate } },
      include: { product: { select: { name: true, sku: true, defaultSellPrice: true, expiryAlertDays: true } } },
      orderBy: { expiryDate: 'asc' },
    });

    const enriched = batches.map((b) => {
      const daysLeft = b.expiryDate
        ? Math.ceil((b.expiryDate.getTime() - now.getTime()) / 86_400_000)
        : null;
      return {
        id: b.id, batchNo: b.batchNo,
        productName: b.product.name, sku: b.product.sku,
        expiryDate: b.expiryDate, daysUntilExpiry: daysLeft,
        qtyOnHand: b.qtyOnHand,
        costValue:   b.qtyOnHand * n(b.costPrice),
        retailValue: b.qtyOnHand * n(b.product.defaultSellPrice),
        isExpired: daysLeft !== null && daysLeft <= 0,
      };
    });

    res.json({
      alertDays: parseInt(alertDays),
      expired:      { count: enriched.filter((b) => b.isExpired).length,  items: enriched.filter((b) => b.isExpired) },
      expiringSoon: { count: enriched.filter((b) => !b.isExpired).length, items: enriched.filter((b) => !b.isExpired) },
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Dispense report ───────────────────────────────────────────────────────────
router.get('/dispense-report', requirePermission('report:dispense'), async (req: AuthRequest, res: Response) => {
  try {
    const { from, to } = req.query as Record<string, string>;
    const branchId = req.user!.branchId;

    const where: any = { branchId };
    const cr = dateRange(from, to);
    if (cr) where.createdAt = cr;

    const [total, completed, cancelled, pending] = await Promise.all([
      prisma.dispenseOrder.count({ where }),
      prisma.dispenseOrder.count({ where: { ...where, status: 'COMPLETED' } }),
      prisma.dispenseOrder.count({ where: { ...where, status: 'CANCELLED' } }),
      prisma.dispenseOrder.count({ where: { ...where, status: 'SENT_TO_OTC' } }),
    ]);

    const orders = await prisma.dispenseOrder.findMany({
      where,
      include: {
        items: { include: { product: { select: { name: true, isRestricted: true } } } },
        pharmacist: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    res.json({ stats: { total, completed, cancelled, pending }, orders });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Audit log ─────────────────────────────────────────────────────────────────
router.get('/audit-log', requirePermission('report:audit'), async (req: AuthRequest, res: Response) => {
  try {
    const { from, to, userId, entity, page = '1', limit = '100' } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    const where: any = {};
    if (userId) where.userId = userId;
    if (entity) where.entity = entity;
    const cr = dateRange(from, to);
    if (cr) where.createdAt = cr;

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where, skip, take,
        include: { user: { select: { fullName: true, username: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.auditLog.count({ where }),
    ]);

    res.json({ data: logs, total, page: parseInt(page), limit: take });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── CSV Export ────────────────────────────────────────────────────────────────
router.get('/export/:type', requirePermission('report:sales'), async (req: AuthRequest, res: Response) => {
  try {
    const { type } = req.params;
    const { from, to } = req.query as Record<string, string>;
    const branchId = req.user!.branchId;
    const cr = dateRange(from, to);

    let rows: any[] = [];
    let filename = '';

    if (type === 'sales') {
      filename = 'sales-export.csv';
      const sales = await prisma.sale.findMany({
        where: { branchId, status: 'COMPLETED', ...(cr ? { createdAt: cr } : {}) },
        include: {
          items: { include: { product: { select: { name: true, sku: true } } } },
          cashier: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10_000,
      });
      rows = sales.flatMap((s) =>
        s.items.map((i) => ({
          SaleNumber: s.saleNumber, Date: s.createdAt.toISOString(),
          Cashier: s.cashier.fullName, Product: i.product.name, SKU: i.product.sku,
          Qty: i.qty, Price: n(i.sellPrice), Discount: n(i.discount), Total: n(i.lineTotal),
          PaymentMethod: s.paymentMethod,
        }))
      );
    } else if (type === 'inventory') {
      filename = 'inventory-export.csv';
      const products = await prisma.product.findMany({
        where: { isActive: true },
        include: { category: { select: { name: true } }, batches: { where: { branchId } } },
        orderBy: { name: 'asc' },
      });
      rows = products.map((p) => ({
        SKU: p.sku, Barcode: p.barcode ?? '',  Name: p.name,
        Category: p.category?.name ?? '',
        TotalStock: p.batches.reduce((s, b) => s + b.qtyOnHand, 0),
        StockValue: p.batches.reduce((s, b) => s + b.qtyOnHand * n(b.costPrice), 0),
        SellPrice: n(p.defaultSellPrice), Unit: p.unit,
      }));
    } else if (type === 'movements') {
      filename = 'stock-movements-export.csv';
      const movements = await prisma.stockMovement.findMany({
        where: { branchId, ...(cr ? { createdAt: cr } : {}) },
        include: {
          product: { select: { name: true, sku: true } },
          user:    { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10_000,
      });
      rows = movements.map((m) => ({
        Date: m.createdAt.toISOString(), Product: m.product.name, SKU: m.product.sku,
        Type: m.type, QtyChange: m.qtyChange, Reason: m.reason ?? '', User: m.user.fullName,
      }));
    } else {
      return res.status(400).json({ error: 'Invalid export type' });
    }

    if (rows.length === 0) return res.status(404).json({ error: 'No data to export' });

    const headers = Object.keys(rows[0]);
    const csv = [
      headers.join(','),
      ...rows.map((row) =>
        headers.map((h) => {
          const val = String(row[h] ?? '');
          return val.includes(',') || val.includes('"') ? `"${val.replace(/"/g, '""')}"` : val;
        }).join(',')
      ),
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (err) {
    console.error('Export error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function weekStart(dateStr: string): string {
  const d = new Date(dateStr);
  d.setDate(d.getDate() - d.getDay());
  return d.toISOString().slice(0, 10);
}

export default router;
