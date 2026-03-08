import { Router, Response } from 'express';
import { body, param } from 'express-validator';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createAuditLog } from '../utils/audit';
import { AuthRequest } from '../types';

const router = Router();
router.use(authenticate);

router.get('/', async (_req: AuthRequest, res: Response) => {
  try {
    const branches = await prisma.branch.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    res.json(branches);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/',
  requirePermission('branch:manage'),
  validate([
    body('name').notEmpty().trim(),
    body('city').optional().trim(),
    body('address').optional().trim(),
    body('phone').optional().trim(),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const branch = await prisma.branch.create({ data: req.body });
      await createAuditLog({
        userId: req.user!.id, action: 'CREATE', entity: 'Branch',
        entityId: branch.id, metadata: { name: branch.name },
      });
      res.status(201).json(branch);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

router.put('/:id',
  requirePermission('branch:manage'),
  validate([param('id').isUUID()]),
  async (req: AuthRequest, res: Response) => {
    try {
      const branch = await prisma.branch.update({
        where: { id: String(req.params.id) },
        data: req.body,
      });
      await createAuditLog({
        userId: req.user!.id, action: 'UPDATE', entity: 'Branch', entityId: branch.id,
      });
      res.json(branch);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

export default router;
