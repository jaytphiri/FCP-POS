/**
 * SMART STOCK INTELLIGENCE ENGINE
 * Reads ProductForecast data and generates/updates SmartReorderAlert rows.
 * Urgency is determined by days-until-stockout vs. lead time.
 *
 *  CRITICAL  → stockout in < leadTime (can't reorder in time)
 *  HIGH      → stockout in < leadTime * 1.5
 *  MEDIUM    → stock below reorder point
 *  LOW       → stock below reorder point * 1.5 (early warning)
 */
import prisma from '../utils/db';
import { childLogger } from '../utils/logger';
import { cacheInvalidatePattern } from '../utils/redis';

const log = childLogger('smartStock');

type Urgency = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

function computeUrgency(
  daysUntilStockout: number | null,
  currentStock: number,
  reorderPoint: number,
  leadDays: number,
): Urgency | null {
  if (daysUntilStockout !== null) {
    if (daysUntilStockout < leadDays)         return 'CRITICAL';
    if (daysUntilStockout < leadDays * 1.5)   return 'HIGH';
  }
  if (currentStock <= reorderPoint)           return 'MEDIUM';
  if (currentStock <= reorderPoint * 1.5)     return 'LOW';
  return null; // adequately stocked
}

export async function runSmartStock(branchId: string): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);

  // Latest forecasts for this branch
  const forecasts = await prisma.productForecast.findMany({
    where: { branchId, forecastDate: today },
    include: { product: { select: { name: true, sku: true } } },
  });

  // Reorder rules for lead time and preferred supplier
  const rules = await prisma.reorderRule.findMany({
    where: { branchId },
    include: {
      product: {
        include: {
          batches: {
            where: { branchId, qtyOnHand: { gt: 0 } },
            select: { costPrice: true, qtyOnHand: true },
          },
        },
      },
    },
  });
  const rulesMap = new Map(rules.map((r) => [r.productId, r]));

  // Resolve active (undismissed) alerts
  const activeAlerts = await prisma.smartReorderAlert.findMany({
    where: { branchId, dismissed: false, resolvedAt: null },
    select: { id: true, productId: true },
  });
  const activeAlertMap = new Map(activeAlerts.map((a) => [a.productId, a.id]));

  let generated = 0, resolved = 0;

  for (const forecast of forecasts) {
    const rule           = rulesMap.get(forecast.productId);
    const leadDays       = rule?.leadDays ?? 7;
    const reorderPoint   = forecast.reorderPoint;
    const currentStock   = forecast.currentStock;
    const daysUntilStockout = forecast.daysUntilStockout;

    const urgency = computeUrgency(daysUntilStockout, currentStock, reorderPoint, leadDays);

    const existingAlertId = activeAlertMap.get(forecast.productId);

    if (urgency === null) {
      // Stock is fine — resolve any existing alert
      if (existingAlertId) {
        await prisma.smartReorderAlert.update({
          where: { id: existingAlertId },
          data: { resolvedAt: new Date() },
        });
        resolved++;
      }
      continue;
    }

    // Estimate cost for suggested order
    const avgCostPrice = rule?.product.batches.length
      ? rule.product.batches.reduce((s, b) => s + Number(b.costPrice), 0) /
        rule.product.batches.length
      : 0;
    const estimatedCost = forecast.suggestedOrderQty * avgCostPrice;

    const reasoning = buildReasoning(urgency, currentStock, daysUntilStockout, leadDays, reorderPoint);

    if (existingAlertId) {
      // Update existing alert
      await prisma.smartReorderAlert.update({
        where: { id: existingAlertId },
        data: {
          urgency,
          currentStock,
          daysUntilStockout: daysUntilStockout ?? undefined,
          suggestedQty: forecast.suggestedOrderQty,
          estimatedCost,
          supplierId: rule?.preferredSupplierId ?? null,
          reasoning,
          generatedAt: new Date(),
        },
      });
    } else {
      await prisma.smartReorderAlert.create({
        data: {
          branchId,
          productId: forecast.productId,
          supplierId: rule?.preferredSupplierId ?? null,
          urgency,
          currentStock,
          daysUntilStockout: daysUntilStockout ?? undefined,
          suggestedQty: forecast.suggestedOrderQty,
          estimatedCost,
          reasoning,
        },
      });
      generated++;
    }
  }

  await cacheInvalidatePattern(`smart-stock:${branchId}:*`);
  log.info({ branchId, generated, resolved }, 'Smart stock run complete');
  return generated;
}

function buildReasoning(
  urgency: Urgency,
  currentStock: number,
  daysUntilStockout: number | null,
  leadDays: number,
  reorderPoint: number,
): string {
  switch (urgency) {
    case 'CRITICAL':
      return `CRITICAL: Only ${currentStock} units remaining. Estimated stockout in ${daysUntilStockout ?? '?'} day(s), which is less than your ${leadDays}-day lead time. Order immediately.`;
    case 'HIGH':
      return `HIGH: ${currentStock} units left, stockout in ~${daysUntilStockout ?? '?'} days. Close to your ${leadDays}-day lead time — order urgently.`;
    case 'MEDIUM':
      return `Stock (${currentStock}) is at or below the reorder point of ${reorderPoint}. Reorder now to maintain safety stock.`;
    case 'LOW':
      return `Early warning: stock (${currentStock}) approaching reorder point (${reorderPoint}). Consider placing an order soon.`;
  }
}
