import { Router, Response } from 'express';
import { body, param } from 'express-validator';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createAuditLog } from '../utils/audit';
import { generateSequence } from '../utils/sequence';
import { AuthRequest } from '../types';
import { requireOpenDay } from '../middleware/daySessionGuard';

const router = Router();
router.use(authenticate);

// ==================== CREATE DISPENSE ORDER ====================
router.post('/',
  requireOpenDay,
  requirePermission('dispense:create'),
  validate([
    body('patientName').notEmpty().trim(),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').notEmpty(),
    body('items.*.qtyRequested').isInt({ min: 1 }),
    body('items.*.lockedPrice').isFloat({ min: 0 }),
    body('items.*.schemePrice').optional().isFloat({ min: 0 }),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        patientName, patientPhone, patientAge, patientId,
        prescriberName, schemeName, schemeMemberNo, notes, items, sendToOtc,
      } = req.body;

      const orderNumber = await generateSequence('DSP');
      const branchId = req.user!.branchId;
      const status = sendToOtc ? 'SENT_TO_OTC' : 'DRAFT';

      const order = await prisma.dispenseOrder.create({
        data: {
          orderNumber, branchId, pharmacistId: req.user!.id,
          patientName, patientPhone, patientAge, patientId,
          prescriberName, schemeName: schemeName || null,
          schemeMemberNo: schemeMemberNo || null,
          notes, status,
          items: {
            create: items.map((item: any) => ({
              productId: item.productId,
              qtyRequested: item.qtyRequested,
              qtyFulfilled: item.qtyFulfilled || 0,
              dosageInstructions: item.dosageInstructions || null,
              lockedPrice: item.lockedPrice,
              schemePrice: item.schemePrice ?? 0,
            })),
          },
        },
        include: {
          items: {
            include: { product: { select: { name: true, sku: true, unit: true } } },
          },
          pharmacist: { select: { fullName: true } },
        },
      });

      await createAuditLog({
        userId: req.user!.id, action: 'CREATE', entity: 'DispenseOrder',
        entityId: order.id, metadata: { orderNumber, patientName, status },
      });

      // Real-time notification handled by the caller (socket emit in index.ts)
      res.status(201).json(order);
    } catch (error: any) {
      console.error('Dispense create error:', error);
      res.status(500).json({ error: error.message || 'Server error' });
    }
  }
);

// ==================== SEND TO OTC ====================
router.post('/:id/send',
  requirePermission('dispense:send'),
  async (req: AuthRequest, res: Response) => {
    try {
      const order = await prisma.dispenseOrder.findUnique({
        where: { id: String(req.params.id) },
      });

      if (!order) return res.status(404).json({ error: 'Order not found' });
      if (order.status !== 'DRAFT') {
        return res.status(400).json({ error: 'Order is not in DRAFT status' });
      }

      const updated = await prisma.dispenseOrder.update({
        where: { id: String(req.params.id) },
        data: { status: 'SENT_TO_OTC' },
        include: {
          items: {
            include: { product: { select: { name: true, sku: true, unit: true } } },
          },
          pharmacist: { select: { fullName: true } },
        },
      });

      await createAuditLog({
        userId: req.user!.id, action: 'SEND_TO_OTC', entity: 'DispenseOrder',
        entityId: order.id,
      });

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== UPDATE DISPENSE ORDER (partial fill etc) ====================
router.put('/:id',
  requirePermission('dispense:create'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { patientName, patientPhone, patientAge, patientId, prescriberName, schemeName, schemeMemberNo, notes, items } = req.body;

      const order = await prisma.dispenseOrder.findUnique({ where: { id: String(req.params.id) } });
      if (!order) return res.status(404).json({ error: 'Order not found' });
      if (order.status !== 'DRAFT') {
        return res.status(400).json({ error: 'Can only edit DRAFT orders' });
      }

      const updated = await prisma.$transaction(async (tx) => {
        // Update order fields
        await tx.dispenseOrder.update({
          where: { id: String(req.params.id) },
          data: { patientName, patientPhone, patientAge, patientId, prescriberName, schemeName: schemeName || null, schemeMemberNo: schemeMemberNo || null, notes },
        });

        // Replace items if provided
        if (items) {
          await tx.dispenseItem.deleteMany({ where: { dispenseOrderId: String(req.params.id) } });
          for (const item of items) {
            await tx.dispenseItem.create({
              data: {
                dispenseOrderId: String(req.params.id),
                productId: item.productId,
                qtyRequested: item.qtyRequested,
                qtyFulfilled: item.qtyFulfilled || 0,
                dosageInstructions: item.dosageInstructions || null,
                lockedPrice: item.lockedPrice,
                schemePrice: item.schemePrice ?? 0,
              },
            });
          }
        }

        return tx.dispenseOrder.findUnique({
          where: { id: String(req.params.id) },
          include: {
            items: { include: { product: { select: { name: true, sku: true, unit: true } } } },
            pharmacist: { select: { fullName: true } },
          },
        });
      });

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== CANCEL DISPENSE ORDER ====================
router.post('/:id/cancel',
  requirePermission('dispense:create'),
  async (req: AuthRequest, res: Response) => {
    try {
      const order = await prisma.dispenseOrder.findUnique({ where: { id: String(req.params.id) } });
      if (!order) return res.status(404).json({ error: 'Order not found' });
      if (order.status === 'COMPLETED') {
        return res.status(400).json({ error: 'Cannot cancel a completed order' });
      }

      const updated = await prisma.dispenseOrder.update({
        where: { id: String(req.params.id) },
        data: { status: 'CANCELLED' },
      });

      await createAuditLog({
        userId: req.user!.id, action: 'CANCEL', entity: 'DispenseOrder',
        entityId: order.id,
      });

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== LIST DISPENSE ORDERS ====================
router.get('/', requirePermission('dispense:view'), async (req: AuthRequest, res: Response) => {
  try {
    const { status, page = '1', limit = '50' } = req.query as Record<string, string>;
    const branchId = req.user!.branchId;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    const where: any = { branchId };
    if (status) where.status = status;

    const [orders, total] = await Promise.all([
      prisma.dispenseOrder.findMany({
        where, skip, take,
        include: {
          items: { include: { product: { select: { name: true, sku: true, unit: true } } } },
          pharmacist: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.dispenseOrder.count({ where }),
    ]);

    res.json({ data: orders, total, page: parseInt(page), limit: take });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== OTC QUEUE (SENT_TO_OTC orders) ====================
router.get('/queue', requirePermission('dispense:view'), async (req: AuthRequest, res: Response) => {
  try {
    const branchId = req.user!.branchId;
    const orders = await prisma.dispenseOrder.findMany({
      where: { branchId, status: 'SENT_TO_OTC' },
      include: {
        items: {
          include: { product: { select: { name: true, sku: true, unit: true, defaultSellPrice: true } } },
        },
        pharmacist: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    res.json(orders);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== SINGLE DISPENSE ORDER ====================
router.get('/:id', requirePermission('dispense:view'), async (req: AuthRequest, res: Response) => {
  try {
    const order = await prisma.dispenseOrder.findUnique({
      where: { id: String(req.params.id) },
      include: {
        items: { include: { product: { select: { name: true, sku: true, unit: true } } } },
        pharmacist: { select: { fullName: true } },
        sales: true,
      },
    });
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json(order);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
