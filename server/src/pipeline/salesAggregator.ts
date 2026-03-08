/**
 * SALES AGGREGATION PIPELINE
 * Computes a DailySalesSnapshot and ProductVelocity rows for a given branch+date.
 * Called nightly by the analytics worker — keeps dashboards fast by pre-computing
 * all heavy aggregations at end-of-day rather than on every dashboard load.
 */
import { Decimal } from '@prisma/client/runtime/library';
import prisma from '../utils/db';
import { childLogger } from '../utils/logger';
import { cacheInvalidatePattern } from '../utils/redis';

const log = childLogger('salesAggregator');

export interface AggregationResult {
  date: string;
  branchId: string;
  transactionCount: number;
  totalRevenue: number;
  totalCost: number;
  totalProfit: number;
  grossMargin: number;
  topProducts: Array<{ productId: string; name: string; qty: number; revenue: number }>;
}

function toNum(d: Decimal | number | null | undefined): number {
  if (d == null) return 0;
  return typeof d === 'number' ? d : parseFloat(d.toString());
}

export async function aggregateDailySales(
  branchId: string,
  date: string,
): Promise<AggregationResult> {
  log.info({ branchId, date }, 'Starting daily aggregation');
  const start = Date.now();

  const dayStart = new Date(`${date}T00:00:00.000Z`);
  const dayEnd   = new Date(`${date}T23:59:59.999Z`);

  // ── 1. Pull only completed sales for the day ─────────────────────────────
  const sales = await prisma.sale.findMany({
    where: {
      branchId,
      status: 'COMPLETED',
      createdAt: { gte: dayStart, lte: dayEnd },
    },
    include: { items: true },
  });

  // ── 2. Aggregate totals ───────────────────────────────────────────────────
  let totalRevenue = 0, totalCost = 0, totalTax = 0, totalDiscount = 0, totalScheme = 0;
  let cashSales = 0, cardSales = 0, mobileSales = 0, creditSales = 0;
  const paymentBreakdown: Record<string, { count: number; total: number }> = {};
  const hourlyMap: Record<number, { count: number; revenue: number }> = {};
  const productMap: Record<string, { name?: string; qty: number; revenue: number; cost: number }> = {};

  for (const sale of sales) {
    const rev = toNum(sale.total);
    const tax = toNum(sale.taxAmount);
    const disc = toNum(sale.discountTotal);
    const scheme = toNum(sale.schemeAmount);

    totalRevenue  += rev;
    totalTax      += tax;
    totalDiscount += disc;
    totalScheme   += scheme;

    const pm = sale.paymentMethod;
    if (!paymentBreakdown[pm]) paymentBreakdown[pm] = { count: 0, total: 0 };
    paymentBreakdown[pm].count++;
    paymentBreakdown[pm].total += rev;

    if (pm === 'CASH')   cashSales   += rev;
    if (pm === 'CARD')   cardSales   += rev;
    if (pm === 'MOBILE') mobileSales += rev;
    if (pm === 'CREDIT') creditSales += rev;

    const hour = new Date(sale.createdAt).getHours();
    if (!hourlyMap[hour]) hourlyMap[hour] = { count: 0, revenue: 0 };
    hourlyMap[hour].count++;
    hourlyMap[hour].revenue += rev;

    // Per-item cost and product tracking
    for (const item of sale.items) {
      const lineRevenue = toNum(item.lineTotal);
      const lineCost    = toNum(item.costPrice) * item.qty;
      totalCost += lineCost;

      if (!productMap[item.productId]) {
        productMap[item.productId] = { qty: 0, revenue: 0, cost: 0 };
      }
      productMap[item.productId].qty     += item.qty;
      productMap[item.productId].revenue += lineRevenue;
      productMap[item.productId].cost    += lineCost;
    }
  }

  const totalProfit  = totalRevenue - totalCost;
  const grossMargin  = totalRevenue > 0 ? totalProfit / totalRevenue : 0;
  const avgTx        = sales.length > 0 ? totalRevenue / sales.length : 0;

  // ── 3. Resolve product names (batch lookup) ───────────────────────────────
  const productIds = Object.keys(productMap);
  if (productIds.length > 0) {
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true },
    });
    products.forEach((p) => {
      if (productMap[p.id]) productMap[p.id].name = p.name;
    });
  }

  const topProducts = Object.entries(productMap)
    .map(([productId, d]) => ({ productId, name: d.name ?? productId, qty: d.qty, revenue: d.revenue }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 20);

  const hourlyBreakdown = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    count: hourlyMap[h]?.count ?? 0,
    revenue: hourlyMap[h]?.revenue ?? 0,
  }));

  // ── 4. Upsert snapshot ────────────────────────────────────────────────────
  await prisma.dailySalesSnapshot.upsert({
    where: { branchId_date: { branchId, date } },
    create: {
      branchId, date,
      transactionCount: sales.length,
      totalRevenue, totalCost, totalProfit, totalTax, totalDiscount,
      cashSales, cardSales, mobileSales, creditSales,
      schemeAmount: totalScheme,
      avgTransaction: avgTx,
      grossMargin,
      paymentBreakdown,
      hourlyBreakdown,
      topProducts,
    },
    update: {
      transactionCount: sales.length,
      totalRevenue, totalCost, totalProfit, totalTax, totalDiscount,
      cashSales, cardSales, mobileSales, creditSales,
      schemeAmount: totalScheme,
      avgTransaction: avgTx,
      grossMargin,
      paymentBreakdown,
      hourlyBreakdown,
      topProducts,
    },
  });

  // ── 5. Upsert per-product velocity rows ───────────────────────────────────
  for (const [productId, data] of Object.entries(productMap)) {
    const profit = data.revenue - data.cost;
    await prisma.productVelocity.upsert({
      where: { productId_branchId_date: { productId, branchId, date } },
      create: { productId, branchId, date, qtySold: data.qty, revenue: data.revenue, cost: data.cost, profit },
      update: { qtySold: data.qty, revenue: data.revenue, cost: data.cost, profit },
    });
  }

  // ── 6. Invalidate cache keys for this branch ──────────────────────────────
  await cacheInvalidatePattern(`analytics:${branchId}:*`);
  await cacheInvalidatePattern(`dashboard:${branchId}:*`);

  const ms = Date.now() - start;
  log.info({ branchId, date, sales: sales.length, ms }, 'Aggregation complete');

  return {
    date, branchId,
    transactionCount: sales.length,
    totalRevenue, totalCost, totalProfit, grossMargin,
    topProducts,
  };
}
