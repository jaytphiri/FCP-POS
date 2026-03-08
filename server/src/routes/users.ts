import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { body, param } from 'express-validator';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createAuditLog } from '../utils/audit';
import { AuthRequest } from '../types';

const router = Router();

router.use(authenticate);

// List users
router.get('/', requirePermission('user:view'), async (req: AuthRequest, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true, username: true, fullName: true, role: true,
        branchId: true, isActive: true, createdAt: true,
        branch: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Create user
router.post('/',
  requirePermission('user:manage'),
  validate([
    body('username').notEmpty().trim().isLength({ min: 3 }),
    body('password').isLength({ min: 6 }),
    body('fullName').notEmpty().trim(),
    body('role').isIn(['ADMIN', 'PHARMACIST', 'OTC_CASHIER', 'MANAGER']),
    body('branchId').notEmpty(),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const { username, password, fullName, role, branchId } = req.body;

      const existing = await prisma.user.findUnique({ where: { username } });
      if (existing) return res.status(400).json({ error: 'Username already exists' });

      const hash = await bcrypt.hash(password, 12);
      const user = await prisma.user.create({
        data: { username, passwordHash: hash, fullName, role, branchId },
      });

      await createAuditLog({
        userId: req.user!.id,
        action: 'CREATE',
        entity: 'User',
        entityId: user.id,
        metadata: { username, role, branchId },
      });

      res.status(201).json({ id: user.id, username, fullName, role, branchId });
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// Update user
router.put('/:id',
  requirePermission('user:manage'),
  validate([
    param('id').isUUID(),
    body('fullName').optional().trim(),
    body('role').optional().isIn(['ADMIN', 'PHARMACIST', 'OTC_CASHIER', 'MANAGER']),
    body('branchId').optional(),
    body('isActive').optional().isBoolean(),
    body('password').optional().isLength({ min: 6 }),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      const { fullName, role, branchId, isActive, password } = req.body;

      const data: any = {};
      if (fullName !== undefined) data.fullName = fullName;
      if (role !== undefined) data.role = role;
      if (branchId !== undefined) data.branchId = branchId;
      if (isActive !== undefined) data.isActive = isActive;
      if (password) data.passwordHash = await bcrypt.hash(password, 12);

      const user = await prisma.user.update({ where: { id }, data });

      await createAuditLog({
        userId: req.user!.id,
        action: 'UPDATE',
        entity: 'User',
        entityId: id,
        metadata: { changes: Object.keys(data) },
      });

      res.json({ id: user.id, username: user.username, fullName: user.fullName, role: user.role });
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

export default router;
