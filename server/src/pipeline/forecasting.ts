/**
 * DEMAND FORECASTING ENGINE
 * Weighted Moving Average + Day-of-Week Seasonality + Trend detection.
 * Runs nightly per branch, outputs ProductForecast rows and days-until-stockout.
 *
 * Algorithm:
 *   1. Fetch last N days of ProductVelocity (sales velocity per product)
 *   2. Compute Weighted Moving Average (recent days weighted higher)
 *   3. Detect trend via linear regression slope
 *   4. Compute day-of-week seasonality factors
 *   5. Apply safety-stock formula:  ss = Z * σ * √(leadTime)
 *   6. Compute Reorder Point: ROP = (avgDailyDemand * leadTime) + safetyStock
 *   7. Persist ProductForecast rows
 */
import prisma from '../utils/db';
import { childLogger } from '../utils/logger';

const log = childLogger('forecasting');

const Z_95 = 1.65; // 95% service level

interface VelocityPoint {
  date: string;
  qty: number;
}

/** Weighted Moving Average — weights decay linearly toward older dates */
function weightedMovingAverage(points: VelocityPoint[]): number {
  if (points.length === 0) return 0;
  const n = points.length;
  let weightedSum = 0, totalWeight = 0;
  points.forEach((p, i) => {
    const weight = i + 1; // older = index 0 (weight 1), newest = highest weight
    weightedSum  += p.qty * weight;
    totalWeight  += weight;
  });
  return totalWeight > 0 ? weightedSum / totalWeight : 0;
}

/** Linear regression slope — positive means growing demand */
function trendSlope(points: VelocityPoint[]): number {
  const n = points.length;
  if (n < 3) return 0;
  const xs = Array.from({ length: n }, (_, i) => i);
  const ys = points.map((p) => p.qty);
  const xMean = xs.reduce((s, x) => s + x, 0) / n;
  const yMean = ys.reduce((s, y) => s + y, 0) / n;
  const numerator   = xs.reduce((s, x, i) => s + (x - xMean) * (ys[i] - yMean), 0);
  const denominator = xs.reduce((s, x) => s + (x - xMean) ** 2, 0);
  return denominator !== 0 ? numerator / denominator : 0;
}

/** Standard deviation of daily quantities */
function stdDev(points: VelocityPoint[]): number {
  if (points.length < 2) return 0;
  const mean = points.reduce((s, p) => s + p.qty, 0) / points.length;
  const variance = points.reduce((s, p) => s + (p.qty - mean) ** 2, 0) / (points.length - 1);
  return Math.sqrt(variance);
}

/** Day-of-week seasonality: returns [mon, tue, wed, thu, fri, sat, sun] multipliers */
function computeSeasonality(points: VelocityPoint[]): number[] {
  const dayTotals  = Array(7).fill(0);
  const dayCounts  = Array(7).fill(0);
  for (const p of points) {
    const dow = new Date(p.date).getDay(); // 0=Sun ... 6=Sat
    dayTotals[dow]  += p.qty;
    dayCounts[dow]  += 1;
  }
  const dayAvgs = dayTotals.map((t, i) => (dayCounts[i] > 0 ? t / dayCounts[i] : 0));
  const overall  = dayAvgs.reduce((s, v) => s + v, 0) / 7 || 1;
  // Normalise: Sunday first in JS Date; return as Mon-Sun
  const reordered = [1, 2, 3, 4, 5, 6, 0].map((dow) =>
    dayAvgs[dow] / overall || 1,
  );
  return reordered;
}

export async function runForecast(branchId: string, date: string): Promise<number> {
  const lookbackDays = 30;
  const sinceDate    = new Date(date);
  sinceDate.setDate(sinceDate.getDate() - lookbackDays);
  const sinceDateStr = sinceDate.toISOString().slice(0, 10);

  // Products that have had any velocity in this branch
  const velocityRows = await prisma.productVelocity.findMany({
    where: {
      branchId,
      date: { gte: sinceDateStr, lte: date },
    },
    orderBy: [{ productId: 'asc' }, { date: 'asc' }],
  });

  // Also include products with reorder rules (even if zero sales recently)
  const reorderRules = await prisma.reorderRule.findMany({
    where: { branchId },
    include: { product: { select: { id: true } } },
  });

  const allProductIds = new Set([
    ...velocityRows.map((r) => r.productId),
    ...reorderRules.map((r) => r.productId),
  ]);

  // Get current stock per product (sum across batches)
  const batches = await prisma.productBatch.groupBy({
    by: ['productId'],
    where: { branchId, qtyOnHand: { gt: 0 } },
    _sum: { qtyOnHand: true },
  });
  const stockMap = new Map(batches.map((b) => [b.productId, b._sum.qtyOnHand ?? 0]));

  // Get lead days per product (from reorder rules or supplier default)
  const rulesMap = new Map(reorderRules.map((r) => [r.productId, r]));

  let forecasted = 0;

  for (const productId of allProductIds) {
    const points: VelocityPoint[] = velocityRows
      .filter((r) => r.productId === productId)
      .map((r) => ({ date: r.date, qty: r.qtySold }));

    // Fill missing days with 0 so seasonality is accurate
    const filledPoints = fillMissingDays(points, sinceDateStr, date);

    const avgDailyDemand  = weightedMovingAverage(filledPoints);
    const slope           = trendSlope(filledPoints);
    const sd              = stdDev(filledPoints);
    const seasonality     = computeSeasonality(filledPoints);

    // Trend factor: +1% per 0.01 slope unit (clamped 0.5–2.0)
    const trendFactor = Math.min(Math.max(1 + slope * 0.1, 0.5), 2.0);

    const rule     = rulesMap.get(productId);
    const leadDays = rule?.leadDays ?? 7;

    // Safety stock: Z * σ * √leadTime
    const safetyStock     = Math.ceil(Z_95 * sd * Math.sqrt(leadDays));
    const reorderPoint    = Math.ceil(avgDailyDemand * trendFactor * leadDays) + safetyStock;
    const suggestedOrderQty = rule?.reorderQty ?? Math.ceil(avgDailyDemand * trendFactor * 30);

    const currentStock    = stockMap.get(productId) ?? 0;
    const daysUntilStockout =
      avgDailyDemand > 0
        ? Math.floor(currentStock / (avgDailyDemand * trendFactor))
        : null;

    const forecast7d  = avgDailyDemand * trendFactor * 7;
    const forecast30d = avgDailyDemand * trendFactor * 30;

    // Confidence: based on data coverage (more days = higher confidence)
    const dataDays   = filledPoints.filter((p) => p.qty > 0).length;
    const confidence = Math.min(dataDays / lookbackDays, 1);

    await prisma.productForecast.upsert({
      where: { productId_branchId_forecastDate: { productId, branchId, forecastDate: date } },
      create: {
        productId, branchId, forecastDate: date,
        avgDailyDemand, forecast7d, forecast30d,
        trendFactor, seasonalityWeekday: seasonality, confidence,
        safetyStock, reorderPoint, suggestedOrderQty,
        daysUntilStockout, currentStock, lookbackDays,
      },
      update: {
        avgDailyDemand, forecast7d, forecast30d,
        trendFactor, seasonalityWeekday: seasonality, confidence,
        safetyStock, reorderPoint, suggestedOrderQty,
        daysUntilStockout, currentStock, lookbackDays,
      },
    });

    forecasted++;
  }

  log.info({ branchId, date, forecasted }, 'Forecast complete');
  return forecasted;
}

/** Fill gaps in velocity data with zero-demand days */
function fillMissingDays(points: VelocityPoint[], from: string, to: string): VelocityPoint[] {
  const existing = new Map(points.map((p) => [p.date, p.qty]));
  const filled: VelocityPoint[] = [];
  const cursor = new Date(from);
  const end    = new Date(to);

  while (cursor <= end) {
    const d = cursor.toISOString().slice(0, 10);
    filled.push({ date: d, qty: existing.get(d) ?? 0 });
    cursor.setDate(cursor.getDate() + 1);
  }
  return filled;
}
