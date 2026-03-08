import { Router, Response } from 'express';
import { body, param } from 'express-validator';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createAuditLog } from '../utils/audit';
import { AuthRequest } from '../types';

const router = Router();
router.use(authenticate);

// Search products - role-aware visibility
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const { search, category, page = '1', limit = '50' } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    const where: any = { isActive: true };

    // OTC_CASHIER can only see non-restricted OTC products
    if (req.user!.role === 'OTC_CASHIER') {
      where.otcVisible = true;
      where.isRestricted = false;
    }

    if (search) {
      where.OR = [
        { name: { contains: search } },
        { barcode: { contains: search } },
        { sku: { contains: search } },
        { genericName: { contains: search } },
      ];
    }

    if (category) {
      where.categoryId = category;
    }

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: {
          category: { select: { id: true, name: true } },
          batches: {
            where: { branchId: req.user!.branchId, qtyOnHand: { gt: 0 } },
            orderBy: { expiryDate: 'asc' },
          },
          branchPrices: {
            where: { branchId: req.user!.branchId },
          },
        },
        skip,
        take,
        orderBy: { name: 'asc' },
      }),
      prisma.product.count({ where }),
    ]);

    // Compute stock totals and effective price
    const enriched = products.map((p) => {
      const totalStock = p.batches.reduce((sum, b) => sum + b.qtyOnHand, 0);
      const effectivePrice = p.branchPrices[0]?.sellPrice ?? p.defaultSellPrice;
      return { ...p, totalStock, effectivePrice };
    });

    res.json({ data: enriched, total, page: parseInt(page), limit: take });
  } catch (error) {
    console.error('Product search error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single product
router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: String(req.params.id) },
      include: {
        category: true,
        batches: {
          where: { branchId: req.user!.branchId },
          orderBy: { expiryDate: 'asc' },
        },
        branchPrices: { where: { branchId: req.user!.branchId } },
        reorderRules: { where: { branchId: req.user!.branchId } },
      },
    });

    if (!product) return res.status(404).json({ error: 'Product not found' });

    // OTC_CASHIER cannot view restricted products
    if (req.user!.role === 'OTC_CASHIER' && (product.isRestricted || !product.otcVisible)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const totalStock = product.batches.reduce((sum, b) => sum + b.qtyOnHand, 0);
    const effectivePrice = product.branchPrices[0]?.sellPrice ?? product.defaultSellPrice;

    res.json({ ...product, totalStock, effectivePrice });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Create product (with optional inline batch/stock)
router.post('/',
  requirePermission('product:create'),
  validate([
    body('name').notEmpty().trim(),
    body('sku').notEmpty().trim(),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        name, sku, barcode, genericName, categoryId,
        otcVisible, isRestricted, requiresPrescription,
        unit, costPrice, markupPercent, defaultSellPrice, taxRate,
        expiryAlertDays, batch,
      } = req.body;

      // Calculate sell price from cost + markup, or use direct sell price
      const cost = parseFloat(costPrice) || 0;
      const markup = parseFloat(markupPercent) || 0;
      const calculatedSellPrice = defaultSellPrice
        ? parseFloat(defaultSellPrice)
        : cost * (1 + markup / 100);

      const product = await prisma.$transaction(async (tx) => {
        const prod = await tx.product.create({
          data: {
            name, sku,
            barcode: barcode || null,
            genericName: genericName || null,
            categoryId: categoryId || null,
            otcVisible: otcVisible !== false,
            isRestricted: isRestricted === true,
            requiresPrescription: requiresPrescription === true,
            unit: unit || 'pcs',
            costPrice: cost,
            markupPercent: markup,
            defaultSellPrice: calculatedSellPrice,
            taxRate: taxRate != null ? parseFloat(taxRate) : null,
            expiryAlertDays: expiryAlertDays ? parseInt(expiryAlertDays) : null,
          },
        });

        // Create inline batch if provided
        if (batch && batch.qty > 0) {
          const batchRecord = await tx.productBatch.create({
            data: {
              productId: prod.id,
              branchId: req.user!.branchId,
              batchNo: batch.batchNo || `INIT-${Date.now()}`,
              expiryDate: batch.expiryDate ? new Date(batch.expiryDate) : null,
              qtyOnHand: parseInt(batch.qty),
              costPrice: cost,
              supplierId: batch.supplierId || null,
            },
          });

          await tx.stockMovement.create({
            data: {
              branchId: req.user!.branchId,
              productId: prod.id,
              batchId: batchRecord.id,
              type: 'RECEIVING',
              qtyChange: parseInt(batch.qty),
              reason: 'Initial stock on product creation',
              userId: req.user!.id,
            },
          });
        }

        return prod;
      });

      await createAuditLog({
        userId: req.user!.id, action: 'CREATE', entity: 'Product',
        entityId: product.id, metadata: { name, sku, costPrice: cost, markupPercent: markup },
      });

      res.status(201).json(product);
    } catch (error: any) {
      if (error.code === 'P2002') {
        return res.status(400).json({ error: 'SKU or barcode already exists' });
      }
      console.error('Product create error:', error);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// Update product
router.put('/:id',
  requirePermission('product:edit'),
  validate([param('id').isUUID()]),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const {
        name, sku, barcode, genericName, categoryId,
        otcVisible, isRestricted, requiresPrescription,
        unit, costPrice, markupPercent, defaultSellPrice, taxRate, isActive,
        expiryAlertDays,
      } = req.body;

      const data: any = {};
      if (name !== undefined) data.name = name;
      if (sku !== undefined) data.sku = sku;
      if (barcode !== undefined) data.barcode = barcode || null;
      if (genericName !== undefined) data.genericName = genericName || null;
      if (categoryId !== undefined) data.categoryId = categoryId || null;
      if (otcVisible !== undefined) data.otcVisible = otcVisible;
      if (isRestricted !== undefined) data.isRestricted = isRestricted;
      if (requiresPrescription !== undefined) data.requiresPrescription = requiresPrescription;
      if (unit !== undefined) data.unit = unit;
      if (costPrice !== undefined) data.costPrice = parseFloat(costPrice) || 0;
      if (markupPercent !== undefined) data.markupPercent = parseFloat(markupPercent) || 0;
      if (expiryAlertDays !== undefined) data.expiryAlertDays = expiryAlertDays ? parseInt(expiryAlertDays) : null;

      // Auto-calculate sell price if cost + markup provided
      if (costPrice !== undefined && markupPercent !== undefined) {
        const cost = parseFloat(costPrice) || 0;
        const markup = parseFloat(markupPercent) || 0;
        data.defaultSellPrice = cost * (1 + markup / 100);
      } else if (defaultSellPrice !== undefined) {
        data.defaultSellPrice = parseFloat(defaultSellPrice);
      }

      if (taxRate !== undefined) data.taxRate = taxRate != null ? parseFloat(taxRate) : null;
      if (isActive !== undefined) data.isActive = isActive;

      const product = await prisma.product.update({ where: { id }, data });

      await createAuditLog({
        userId: req.user!.id, action: 'UPDATE', entity: 'Product',
        entityId: id, metadata: { changes: Object.keys(data) },
      });

      res.json(product);
    } catch (error: any) {
      if (error.code === 'P2002') {
        return res.status(400).json({ error: 'SKU or barcode already exists' });
      }
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// Add stock to existing product (new batch or add to existing batch)
router.post('/:id/batches',
  requirePermission('product:edit'),
  validate([
    param('id').isUUID(),
    body('qty').isInt({ min: 1 }),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const { batchId, batchNo, expiryDate, qty, costPrice, supplierId } = req.body;
      const branchId = req.user!.branchId;
      const quantity = parseInt(qty);

      const result = await prisma.$transaction(async (tx) => {
        if (batchId) {
          // Add to existing batch
          const batch = await tx.productBatch.update({
            where: { id: batchId },
            data: { qtyOnHand: { increment: quantity } },
          });

          await tx.stockMovement.create({
            data: {
              branchId, productId: id, batchId,
              type: 'RECEIVING', qtyChange: quantity,
              reason: `Added ${quantity} to batch ${batch.batchNo}`,
              userId: req.user!.id,
            },
          });

          return batch;
        } else {
          // Create new batch
          const batch = await tx.productBatch.create({
            data: {
              productId: id, branchId,
              batchNo: batchNo || `B-${Date.now()}`,
              expiryDate: expiryDate ? new Date(expiryDate) : null,
              qtyOnHand: quantity,
              costPrice: parseFloat(costPrice) || 0,
              supplierId: supplierId || null,
            },
          });

          await tx.stockMovement.create({
            data: {
              branchId, productId: id, batchId: batch.id,
              type: 'RECEIVING', qtyChange: quantity,
              reason: `New batch ${batch.batchNo} created`,
              userId: req.user!.id,
            },
          });

          return batch;
        }
      });

      await createAuditLog({
        userId: req.user!.id, action: 'ADD_STOCK', entity: 'Product',
        entityId: id, metadata: { qty: quantity, batchId: result.id },
      });

      res.status(201).json(result);
    } catch (error: any) {
      console.error('Add batch error:', error);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// Soft delete product
router.delete('/:id',
  requirePermission('product:delete'),
  async (req: AuthRequest, res: Response) => {
    try {
      await prisma.product.update({
        where: { id: String(req.params.id) },
        data: { isActive: false },
      });
      await createAuditLog({
        userId: req.user!.id, action: 'DELETE', entity: 'Product', entityId: String(req.params.id),
      });
      res.json({ message: 'Product deactivated' });
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// Get categories
router.get('/meta/categories', async (_req: AuthRequest, res: Response) => {
  try {
    const categories = await prisma.category.findMany({ orderBy: { name: 'asc' } });
    res.json(categories);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Create category
router.post('/meta/categories',
  requirePermission('product:create'),
  validate([body('name').notEmpty().trim()]),
  async (req: AuthRequest, res: Response) => {
    try {
      const category = await prisma.category.create({
        data: { name: req.body.name, parentId: req.body.parentId || null },
      });
      res.status(201).json(category);
    } catch (error: any) {
      if (error.code === 'P2002') return res.status(400).json({ error: 'Category already exists' });
      res.status(500).json({ error: 'Server error' });
    }
  }
);

export default router;
