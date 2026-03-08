import { Router, Response } from 'express';
import { body, param, query } from 'express-validator';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createAuditLog } from '../utils/audit';
import { generateSequence } from '../utils/sequence';
import { config } from '../utils/config';
import { AuthRequest } from '../types';

const router = Router();
router.use(authenticate);

// ==================== BATCHES ====================

// List batches for a product at user's branch
router.get('/batches/:productId', async (req: AuthRequest, res: Response) => {
  try {
    const batches = await prisma.productBatch.findMany({
      where: { productId: String(req.params.productId), branchId: req.user!.branchId },
      include: { supplier: { select: { name: true } } },
      orderBy: { expiryDate: 'asc' },
    });
    res.json(batches);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== STOCK ADJUSTMENT ====================

router.post('/adjust',
  requirePermission('stock:adjust'),
  validate([
    body('productId').notEmpty(),
    body('batchId').optional(),
    body('qtyChange').isInt(),
    body('reason').notEmpty().trim(),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const { productId, batchId, qtyChange, reason } = req.body;
      const branchId = req.user!.branchId;

      await prisma.$transaction(async (tx) => {
        if (batchId) {
          const batch = await tx.productBatch.findUnique({ where: { id: batchId } });
          if (!batch) throw new Error('Batch not found');
          if (batch.qtyOnHand + qtyChange < 0) throw new Error('Insufficient stock in batch');

          await tx.productBatch.update({
            where: { id: batchId },
            data: { qtyOnHand: { increment: qtyChange } },
          });
        }

        await tx.stockMovement.create({
          data: {
            branchId, productId, batchId: batchId || null,
            type: 'ADJUSTMENT', qtyChange, reason,
            userId: req.user!.id,
          },
        });
      });

      await createAuditLog({
        userId: req.user!.id, action: 'STOCK_ADJUSTMENT', entity: 'Product',
        entityId: productId, metadata: { qtyChange, reason },
      });

      res.json({ message: 'Stock adjusted' });
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Server error' });
    }
  }
);

// ==================== RECEIVING (GRN) ====================

router.post('/receive',
  requirePermission('stock:receive'),
  validate([
    body('supplierId').notEmpty(),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').notEmpty(),
    body('items.*.batchNo').notEmpty(),
    body('items.*.qty').isInt({ min: 1 }),
    body('items.*.costPrice').isFloat({ min: 0 }),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const { supplierId, items, notes } = req.body;
      const branchId = req.user!.branchId;
      const receiptNo = await generateSequence('GRN');

      const receipt = await prisma.$transaction(async (tx) => {
        let totalCost = 0;

        const pr = await tx.purchaseReceipt.create({
          data: {
            receiptNo, supplierId, branchId,
            receivedBy: req.user!.id, notes: notes || null, totalCost: 0,
          },
        });

        for (const item of items) {
          const { productId, batchNo, qty, costPrice, expiryDate } = item;
          totalCost += qty * costPrice;

          await tx.purchaseReceiptItem.create({
            data: {
              receiptId: pr.id, productId, batchNo,
              qty, costPrice,
              expiryDate: expiryDate ? new Date(expiryDate) : null,
            },
          });

          // Create or update batch
          const existingBatch = await tx.productBatch.findFirst({
            where: { productId, branchId, batchNo },
          });

          let batchId: string;
          if (existingBatch) {
            await tx.productBatch.update({
              where: { id: existingBatch.id },
              data: { qtyOnHand: { increment: qty }, costPrice },
            });
            batchId = existingBatch.id;
          } else {
            const newBatch = await tx.productBatch.create({
              data: {
                productId, branchId, batchNo,
                expiryDate: expiryDate ? new Date(expiryDate) : null,
                qtyOnHand: qty, costPrice, supplierId,
              },
            });
            batchId = newBatch.id;
          }

          await tx.stockMovement.create({
            data: {
              branchId, productId, batchId,
              type: 'RECEIVING', qtyChange: qty,
              refTable: 'purchase_receipts', refId: pr.id,
              reason: `GRN ${receiptNo}`,
              userId: req.user!.id,
            },
          });
        }

        await tx.purchaseReceipt.update({
          where: { id: pr.id },
          data: { totalCost },
        });

        return pr;
      });

      await createAuditLog({
        userId: req.user!.id, action: 'RECEIVE_STOCK', entity: 'PurchaseReceipt',
        entityId: receipt.id, metadata: { receiptNo, itemCount: items.length },
      });

      res.status(201).json({ id: receipt.id, receiptNo });
    } catch (error: any) {
      console.error('Receiving error:', error);
      res.status(500).json({ error: error.message || 'Server error' });
    }
  }
);

// ==================== STOCK MOVEMENTS LEDGER ====================

router.get('/movements', async (req: AuthRequest, res: Response) => {
  try {
    const { productId, type, from, to, page = '1', limit = '50' } = req.query as Record<string, string>;
    const branchId = req.user!.branchId;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    const where: any = { branchId };
    if (productId) where.productId = productId;
    if (type) where.type = type;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from);
      if (to) where.createdAt.lte = new Date(to + 'T23:59:59');
    }

    const [movements, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where, skip, take,
        include: {
          product: { select: { name: true, sku: true } },
          batch: { select: { batchNo: true } },
          user: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.stockMovement.count({ where }),
    ]);

    res.json({ data: movements, total, page: parseInt(page), limit: take });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== NEAR-EXPIRY ALERTS ====================

router.get('/near-expiry', async (req: AuthRequest, res: Response) => {
  try {
    const days = parseInt((req.query.days as string) || String(config.expiryAlertDays));
    const alertDate = new Date();
    alertDate.setDate(alertDate.getDate() + days);

    const batches = await prisma.productBatch.findMany({
      where: {
        branchId: req.user!.branchId,
        qtyOnHand: { gt: 0 },
        expiryDate: { lte: alertDate, not: null },
      },
      include: { product: { select: { name: true, sku: true } } },
      orderBy: { expiryDate: 'asc' },
    });

    res.json(batches);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== REORDER ALERTS ====================

router.get('/reorder-alerts', async (req: AuthRequest, res: Response) => {
  try {
    const branchId = req.user!.branchId;
    const rules = await prisma.reorderRule.findMany({
      where: { branchId },
      include: {
        product: {
          include: {
            batches: { where: { branchId, qtyOnHand: { gt: 0 } } },
          },
        },
      },
    });

    const alerts = rules
      .map((rule) => {
        const totalStock = rule.product.batches.reduce((sum, b) => sum + b.qtyOnHand, 0);
        return {
          productId: rule.productId,
          productName: rule.product.name,
          totalStock,
          reorderPoint: rule.reorderPoint,
          reorderQty: rule.reorderQty,
          needsReorder: totalStock <= rule.reorderPoint,
        };
      })
      .filter((a) => a.needsReorder);

    res.json(alerts);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== SUPPLIERS ====================

router.get('/suppliers', async (_req: AuthRequest, res: Response) => {
  try {
    const suppliers = await prisma.supplier.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    res.json(suppliers);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/suppliers',
  requirePermission('supplier:manage'),
  validate([body('name').notEmpty().trim()]),
  async (req: AuthRequest, res: Response) => {
    try {
      const supplier = await prisma.supplier.create({ data: req.body });
      await createAuditLog({
        userId: req.user!.id, action: 'CREATE', entity: 'Supplier', entityId: supplier.id,
      });
      res.status(201).json(supplier);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

router.put('/suppliers/:id',
  requirePermission('supplier:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const supplier = await prisma.supplier.update({
        where: { id: String(req.params.id) },
        data: req.body,
      });
      res.json(supplier);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== PURCHASE RECEIPTS (GRN History) ====================

router.get('/purchase-receipts', async (req: AuthRequest, res: Response) => {
  try {
    const { page = '1', limit = '20' } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const receipts = await prisma.purchaseReceipt.findMany({
      where: { branchId: req.user!.branchId },
      include: {
        supplier: { select: { name: true } },
        items: true,
      },
      skip,
      take: parseInt(limit),
      orderBy: { receivedAt: 'desc' },
    });

    res.json(receipts);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
