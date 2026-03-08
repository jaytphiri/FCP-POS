import { Router, Response } from 'express';
import { body } from 'express-validator';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createAuditLog } from '../utils/audit';
import { AuthRequest } from '../types';

const router = Router();
router.use(authenticate);

// ==================== LIST SUPPLIERS ====================
router.get('/', requirePermission('supplier:manage'), async (req: AuthRequest, res: Response) => {
  try {
    const suppliers = await prisma.supplier.findMany({
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { batches: true, purchaseOrders: true } },
      },
    });
    res.json(suppliers);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== CREATE SUPPLIER ====================
router.post('/',
  requirePermission('supplier:manage'),
  validate([
    body('name').trim().notEmpty().withMessage('Supplier name is required'),
    body('contact').optional().trim(),
    body('phone').optional().trim(),
    body('email').optional().trim().isEmail().withMessage('Invalid email'),
    body('address').optional().trim(),
    body('leadDays').optional().isInt({ min: 0 }).withMessage('Lead days must be a non-negative integer'),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const { name, contact = '', phone = '', email = '', address = '', leadDays = 7 } = req.body;

      const supplier = await prisma.supplier.create({
        data: { name, contact, phone, email, address, leadDays: parseInt(leadDays) },
      });

      await createAuditLog({
        userId: req.user!.id, action: 'CREATE_SUPPLIER', entity: 'Supplier', entityId: supplier.id,
        metadata: { name },
      });

      res.status(201).json(supplier);
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Server error' });
    }
  }
);

// ==================== UPDATE SUPPLIER ====================
router.put('/:id',
  requirePermission('supplier:manage'),
  validate([
    body('name').trim().notEmpty().withMessage('Supplier name is required'),
    body('contact').optional().trim(),
    body('phone').optional().trim(),
    body('email').optional().trim().isEmail().withMessage('Invalid email'),
    body('address').optional().trim(),
    body('leadDays').optional().isInt({ min: 0 }),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id) as string;
      const { name, contact, phone, email, address, leadDays, isActive } = req.body;

      const existing = await prisma.supplier.findUnique({ where: { id } });
      if (!existing) return res.status(404).json({ error: 'Supplier not found' });

      const supplier = await prisma.supplier.update({
        where: { id },
        data: {
          name,
          ...(contact !== undefined && { contact }),
          ...(phone !== undefined && { phone }),
          ...(email !== undefined && { email }),
          ...(address !== undefined && { address }),
          ...(leadDays !== undefined && { leadDays: parseInt(leadDays) }),
          ...(isActive !== undefined && { isActive }),
        },
      });

      await createAuditLog({
        userId: req.user!.id, action: 'UPDATE_SUPPLIER', entity: 'Supplier', entityId: id,
        metadata: { name },
      });

      res.json(supplier);
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Server error' });
    }
  }
);

// ==================== DELETE SUPPLIER ====================
router.delete('/:id',
  requirePermission('supplier:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id) as string;

      const existing = await prisma.supplier.findUnique({
        where: { id },
        include: { _count: { select: { batches: true, purchaseOrders: true } } },
      });
      if (!existing) return res.status(404).json({ error: 'Supplier not found' });

      // Soft-delete if linked to batches/orders; hard-delete if unused
      if (existing._count.batches > 0 || existing._count.purchaseOrders > 0) {
        await prisma.supplier.update({ where: { id }, data: { isActive: false } });
        await createAuditLog({
          userId: req.user!.id, action: 'DEACTIVATE_SUPPLIER', entity: 'Supplier', entityId: id,
          metadata: { name: existing.name, reason: 'has_linked_records' },
        });
        return res.json({ message: 'Supplier deactivated (has linked records and cannot be permanently deleted)' });
      }

      await prisma.supplier.delete({ where: { id } });
      await createAuditLog({
        userId: req.user!.id, action: 'DELETE_SUPPLIER', entity: 'Supplier', entityId: id,
        metadata: { name: existing.name },
      });

      res.json({ message: 'Supplier deleted' });
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Server error' });
    }
  }
);

export default router;
