import { Router, Response } from 'express';
import { body } from 'express-validator';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createAuditLog } from '../utils/audit';
import { AuthRequest } from '../types';

const router = Router();
router.use(authenticate);

// ==================== INITIATE STOCK TAKE ====================
router.post('/sessions',
  requirePermission('stocktake:initiate'),
  validate([body('notes').optional().trim()]),
  async (req: AuthRequest, res: Response) => {
    try {
      const branchId = req.user!.branchId;

      // Check for existing open session
      const existing = await prisma.stockTakeSession.findFirst({
        where: { branchId, status: 'OPEN' },
      });
      if (existing) {
        return res.status(400).json({ error: 'An open stock take session already exists for this branch' });
      }

      // Create session with count entries for all active products with stock
      const session = await prisma.$transaction(async (tx) => {
        const sess = await tx.stockTakeSession.create({
          data: {
            branchId,
            initiatedBy: req.user!.id,
            notes: req.body.notes || null,
          },
        });

        // Get all products with batches at this branch
        const products = await tx.product.findMany({
          where: { isActive: true },
          include: {
            batches: { where: { branchId } },
          },
        });

        const countData = products.map((p) => {
          const expectedQty = p.batches.reduce((sum, b) => sum + b.qtyOnHand, 0);
          return {
            sessionId: sess.id,
            productId: p.id,
            expectedQty,
          };
        });

        if (countData.length > 0) {
          await tx.stockTakeCount.createMany({ data: countData });
        }

        return sess;
      });

      await createAuditLog({
        userId: req.user!.id, action: 'INITIATE_STOCKTAKE', entity: 'StockTakeSession',
        entityId: session.id,
      });

      res.status(201).json(session);
    } catch (error: any) {
      console.error('Stock take init error:', error);
      res.status(500).json({ error: error.message || 'Server error' });
    }
  }
);

// ==================== LIST SESSIONS ====================
router.get('/sessions', async (req: AuthRequest, res: Response) => {
  try {
    const sessions = await prisma.stockTakeSession.findMany({
      where: { branchId: req.user!.branchId },
      include: { user: { select: { fullName: true } } },
      orderBy: { startedAt: 'desc' },
    });
    res.json(sessions);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== GET COUNT SHEET ====================
router.get('/sessions/:id/counts', async (req: AuthRequest, res: Response) => {
  try {
    const counts = await prisma.stockTakeCount.findMany({
      where: { sessionId: String(req.params.id) as string },
      include: {
        product: { select: { name: true, sku: true, barcode: true, unit: true } },
        counter: { select: { fullName: true } },
      },
      orderBy: { product: { name: 'asc' } },
    });
    res.json(counts);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== RECORD COUNT ====================
router.put('/counts/:id',
  requirePermission('stocktake:count'),
  validate([body('countedQty').isInt({ min: 0 })]),
  async (req: AuthRequest, res: Response) => {
    try {
      const count = await prisma.stockTakeCount.update({
        where: { id: String(req.params.id) as string },
        data: {
          countedQty: req.body.countedQty,
          countedBy: req.user!.id,
          countedAt: new Date(),
        },
      });
      res.json(count);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== CLOSE STOCK TAKE ====================
router.post('/sessions/:id/close',
  requirePermission('stocktake:close'),
  async (req: AuthRequest, res: Response) => {
    try {
      const session = await prisma.stockTakeSession.findUnique({
        where: { id: String(req.params.id) as string },
        include: { counts: true },
      });

      if (!session) return res.status(404).json({ error: 'Session not found' });
      if (session.status !== 'OPEN') return res.status(400).json({ error: 'Session is already closed' });

      const variances: { productId: string; expected: number; counted: number; variance: number }[] = [];

      await prisma.$transaction(async (tx) => {
        for (const count of session.counts) {
          if (count.countedQty === null) continue; // skip uncounted

          const variance = count.countedQty - count.expectedQty;
          if (variance !== 0) {
            variances.push({
              productId: count.productId,
              expected: count.expectedQty,
              counted: count.countedQty,
              variance,
            });

            // Create stock adjustment movement
            await tx.stockMovement.create({
              data: {
                branchId: session.branchId,
                productId: count.productId,
                type: 'STOCK_TAKE_VARIANCE',
                qtyChange: variance,
                refTable: 'stock_take_sessions',
                refId: session.id,
                reason: `Stock take variance: expected ${count.expectedQty}, counted ${count.countedQty}`,
                userId: req.user!.id,
              },
            });

            // Adjust the first available batch (simplified approach)
            const batches = await tx.productBatch.findMany({
              where: { productId: count.productId, branchId: session.branchId },
              orderBy: { receivedAt: 'desc' },
            });

            if (batches.length > 0) {
              const newQty = Math.max(0, batches[0].qtyOnHand + variance);
              await tx.productBatch.update({
                where: { id: batches[0].id },
                data: { qtyOnHand: newQty },
              });
            }
          }
        }

        await tx.stockTakeSession.update({
          where: { id: session.id },
          data: { status: 'CLOSED', closedAt: new Date() },
        });
      });

      await createAuditLog({
        userId: req.user!.id, action: 'CLOSE_STOCKTAKE', entity: 'StockTakeSession',
        entityId: session.id, metadata: { varianceCount: variances.length },
      });

      res.json({ message: 'Stock take closed', variances });
    } catch (error: any) {
      console.error('Stock take close error:', error);
      res.status(500).json({ error: error.message || 'Server error' });
    }
  }
);

// ==================== INTER-STOCKTAKE REPORT ====================
// Shows product flow and income between two stock take sessions
router.get('/inter-report', requirePermission('report:inventory'), async (req: AuthRequest, res: Response) => {
  try {
    const { fromSessionId, toSessionId } = req.query as Record<string, string>;
    const branchId = req.user!.branchId;

    // Get the two sessions to determine date range
    let fromDate: Date;
    let toDate: Date;

    if (fromSessionId && toSessionId) {
      const fromSession = await prisma.stockTakeSession.findUnique({ where: { id: fromSessionId } });
      const toSession = await prisma.stockTakeSession.findUnique({ where: { id: toSessionId } });
      if (!fromSession || !toSession) return res.status(404).json({ error: 'Session not found' });
      fromDate = fromSession.startedAt;
      toDate = toSession.closedAt || toSession.startedAt;
    } else {
      // Default: last two closed sessions
      const sessions = await prisma.stockTakeSession.findMany({
        where: { branchId, status: 'CLOSED' },
        orderBy: { startedAt: 'desc' },
        take: 2,
      });
      if (sessions.length < 2) {
        return res.json({
          message: 'Need at least 2 closed stock take sessions to generate this report.',
          products: [],
          totals: { totalRevenue: 0, totalCostOfGoods: 0, totalProfit: 0, totalReceived: 0, totalSold: 0 },
          period: null,
        });
      }
      toDate = sessions[0].closedAt || sessions[0].startedAt;
      fromDate = sessions[1].startedAt;
    }

    // Get all stock movements in the period
    const movements = await prisma.stockMovement.findMany({
      where: {
        branchId,
        createdAt: { gte: fromDate, lte: toDate },
      },
      include: {
        product: { select: { name: true, sku: true, costPrice: true, defaultSellPrice: true } },
      },
    });

    // Get sales in the period
    const sales = await prisma.sale.findMany({
      where: {
        branchId,
        status: 'COMPLETED',
        createdAt: { gte: fromDate, lte: toDate },
      },
      include: {
        items: { include: { product: { select: { name: true, sku: true, categoryId: true } } } },
      },
    });

    // Aggregate by product
    const productMap: Record<string, {
      name: string; sku: string;
      received: number; sold: number; adjusted: number;
      revenue: number; costOfGoods: number; profit: number;
    }> = {};

    for (const m of movements) {
      if (!productMap[m.productId]) {
        productMap[m.productId] = {
          name: m.product.name, sku: m.product.sku,
          received: 0, sold: 0, adjusted: 0,
          revenue: 0, costOfGoods: 0, profit: 0,
        };
      }
      if (m.type === 'RECEIVING') productMap[m.productId].received += m.qtyChange;
      else if (m.type === 'SALE') productMap[m.productId].sold += Math.abs(m.qtyChange);
      else if (m.type === 'STOCK_TAKE_VARIANCE' || m.type === 'ADJUSTMENT') {
        productMap[m.productId].adjusted += m.qtyChange;
      }
    }

    // Add revenue/profit from sales
    for (const sale of sales) {
      for (const item of sale.items) {
        if (!productMap[item.productId]) {
          productMap[item.productId] = {
            name: item.product.name, sku: item.product.sku,
            received: 0, sold: 0, adjusted: 0,
            revenue: 0, costOfGoods: 0, profit: 0,
          };
        }
        productMap[item.productId].revenue += Number(item.lineTotal);
        productMap[item.productId].costOfGoods += Number(item.costPrice) * item.qty;
        productMap[item.productId].profit += (Number(item.sellPrice) - Number(item.costPrice)) * item.qty - Number(item.discount);
      }
    }

    const products = Object.entries(productMap)
      .map(([id, data]) => ({ productId: id, ...data }))
      .sort((a, b) => b.revenue - a.revenue);

    const totals = {
      totalRevenue: products.reduce((s, p) => s + p.revenue, 0),
      totalCostOfGoods: products.reduce((s, p) => s + p.costOfGoods, 0),
      totalProfit: products.reduce((s, p) => s + p.profit, 0),
      totalReceived: products.reduce((s, p) => s + p.received, 0),
      totalSold: products.reduce((s, p) => s + p.sold, 0),
    };

    res.json({
      period: { from: fromDate, to: toDate },
      products,
      totals,
    });
  } catch (error: any) {
    console.error('Inter-stocktake report error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
