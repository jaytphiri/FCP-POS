import { Router, Response } from 'express';
import { body } from 'express-validator';
import prisma from '../utils/db';
import { authenticate, requirePermission } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createAuditLog } from '../utils/audit';
import { generateSequence } from '../utils/sequence';
import { config } from '../utils/config';
import { AuthRequest, CartItem } from '../types';
import { requireOpenDay } from '../middleware/daySessionGuard';

const router = Router();
router.use(authenticate);

/** Convert Prisma Decimal (or number) to JS number safely */
function n(v: any): number {
  if (v == null) return 0;
  return typeof v === 'number' ? v : parseFloat(v.toString());
}

// ==================== CHECKOUT (Create Sale) ====================
router.post('/checkout',
  requireOpenDay,
  requirePermission('sale:create'),
  validate([
    body('items').isArray({ min: 1 }),
    body('items.*.productId').notEmpty(),
    body('items.*.qty').isInt({ min: 1 }),
    body('items.*.sellPrice').isFloat({ min: 0 }),
    body('paymentMethod').isIn(['CASH', 'CARD', 'MOBILE', 'SPLIT', 'CREDIT']),
    body('customerName').if(body('paymentMethod').equals('CREDIT')).notEmpty().withMessage('Customer name required for credit sales'),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        items, paymentMethod, paymentDetails,
        customerName, dispenseOrderId, schemeAmount,
      } = req.body;

      const branchId = req.user!.branchId;
      const saleNumber = await generateSequence('SAL');

      const sale = await prisma.$transaction(async (tx) => {
        let subtotal = 0;
        let taxAmount = 0;
        let discountTotal = 0;

        // Validate stock and prepare sale items
        const saleItems: any[] = [];

        for (const item of items as CartItem[]) {
          const product = await tx.product.findUnique({
            where: { id: item.productId },
            include: {
              batches: {
                where: { branchId, qtyOnHand: { gt: 0 } },
                orderBy: { expiryDate: 'asc' }, // FEFO
              },
            },
          });

          if (!product) throw new Error(`Product not found: ${item.productId}`);

          // OTC_CASHIER cannot sell restricted products unless from dispense
          if (
            req.user!.role === 'OTC_CASHIER' &&
            product.isRestricted &&
            !item.isFromDispense
          ) {
            throw new Error(`Cannot sell restricted product: ${product.name}`);
          }

          // Validate discount permissions
          const discountPct = item.sellPrice > 0 ? (item.discount / item.sellPrice) * 100 : 0;
          if (
            req.user!.role === 'OTC_CASHIER' &&
            discountPct > config.maxCashierDiscount
          ) {
            throw new Error(`Discount exceeds allowed limit for ${product.name}`);
          }

          // Deduct stock using FEFO (First Expiry First Out)
          let remainingQty = item.qty;
          let totalCost = 0;
          const batchDeductions: { batchId: string; qty: number; costPrice: number }[] = [];

          // If specific batch requested, use it
          if (item.batchId) {
            const batch = await tx.productBatch.findUnique({ where: { id: item.batchId } });
            if (!batch || batch.qtyOnHand < remainingQty) {
              throw new Error(`Insufficient stock in specified batch for ${product.name}`);
            }
            batchDeductions.push({ batchId: batch.id, qty: remainingQty, costPrice: n(batch.costPrice) });
            remainingQty = 0;
          } else {
            // FEFO allocation
            for (const batch of product.batches) {
              if (remainingQty <= 0) break;
              const deduct = Math.min(batch.qtyOnHand, remainingQty);
              batchDeductions.push({ batchId: batch.id, qty: deduct, costPrice: n(batch.costPrice) });
              remainingQty -= deduct;
            }
          }

          if (remainingQty > 0) {
            throw new Error(`Insufficient stock for ${product.name}. Short by ${remainingQty}`);
          }

          // Deduct from batches and create movements
          for (const bd of batchDeductions) {
            await tx.productBatch.update({
              where: { id: bd.batchId },
              data: { qtyOnHand: { decrement: bd.qty } },
            });
            totalCost += bd.qty * bd.costPrice;
          }

          const taxRate = n(product.taxRate) || config.tax.defaultRate;
          const lineSubtotal = item.qty * item.sellPrice - item.discount;
          const lineTax = lineSubtotal * taxRate;
          const lineTotal = lineSubtotal + lineTax;

          subtotal += item.qty * item.sellPrice;
          taxAmount += lineTax;
          discountTotal += item.discount;

          saleItems.push({
            productId: item.productId,
            batchId: batchDeductions[0]?.batchId || null,
            qty: item.qty,
            sellPrice: item.sellPrice,
            costPrice: totalCost / item.qty,
            discount: item.discount,
            taxRate,
            lineTotal,
            isFromDispense: item.isFromDispense || false,
          });

          // Store deductions on item — movements created after sale ID is known (no race condition)
          (item as any)._batchDeductions = batchDeductions;
        }

        const total = subtotal - discountTotal + taxAmount;
        const costOfGoods = saleItems.reduce((s: number, i: any) => s + i.costPrice * i.qty, 0);
        const grossProfit = total - costOfGoods;

        // Credit sales: stock deducts but payment is pending
        const paymentStatus = paymentMethod === 'CREDIT' ? 'PENDING' : 'PAID';

        const newSale = await tx.sale.create({
          data: {
            saleNumber, branchId, cashierId: req.user!.id,
            customerName: customerName || null,
            dispenseOrderId: dispenseOrderId || null,
            subtotal, taxAmount, discountTotal, total,
            costOfGoods, grossProfit,
            paymentMethod,
            paymentStatus,
            paymentDetails: paymentDetails ?? null,
            schemeAmount: schemeAmount ?? 0,
            items: { create: saleItems },
          },
          include: {
            items: { include: { product: { select: { name: true, sku: true, unit: true } } } },
            cashier: { select: { fullName: true } },
            branch: { select: { name: true } },
          },
        });

        // Create stock movements NOW that we have the real sale ID — no pending placeholder
        for (const item of items as CartItem[]) {
          const batchDeductions: { batchId: string; qty: number }[] = (item as any)._batchDeductions ?? [];
          for (const bd of batchDeductions) {
            await tx.stockMovement.create({
              data: {
                branchId, productId: item.productId, batchId: bd.batchId,
                type: 'SALE', qtyChange: -bd.qty,
                refTable: 'sales', refId: newSale.id,
                userId: req.user!.id,
              },
            });
          }
        }

        // If linked to dispense order, mark it completed
        if (dispenseOrderId) {
          await tx.dispenseOrder.update({
            where: { id: dispenseOrderId },
            data: { status: 'COMPLETED' },
          });

          // Update fulfilled quantities
          const dispenseOrder = await tx.dispenseOrder.findUnique({
            where: { id: dispenseOrderId },
            include: { items: true },
          });

          if (dispenseOrder) {
            for (const di of dispenseOrder.items) {
              const saleItem = saleItems.find(
                (si: any) => si.productId === di.productId && si.isFromDispense
              );
              if (saleItem) {
                await tx.dispenseItem.update({
                  where: { id: di.id },
                  data: { qtyFulfilled: saleItem.qty },
                });
              }
            }
          }
        }

        return newSale;
      });

      await createAuditLog({
        userId: req.user!.id, action: 'SALE', entity: 'Sale',
        entityId: sale.id, metadata: { saleNumber, total: sale.total, paymentMethod, paymentStatus: sale.paymentStatus },
      });

      // Return sale data for receipt
      res.status(201).json({
        ...sale,
        receipt: {
          storeName: config.receipt.storeName,
          storeAddress: config.receipt.storeAddress,
          storePhone: config.receipt.storePhone,
          branchName: sale.branch.name,
          saleNumber: sale.saleNumber,
          date: sale.createdAt,
          cashierName: sale.cashier.fullName,
          items: sale.items.map((i) => ({
            name: i.product.name,
            qty: i.qty,
            price: i.sellPrice,
            discount: i.discount,
            total: i.lineTotal,
            unit: i.product.unit,
          })),
          subtotal: sale.subtotal,
          taxAmount: sale.taxAmount,
          discountTotal: sale.discountTotal,
          total: sale.total,
          paymentMethod: sale.paymentMethod,
          paymentStatus: sale.paymentStatus,
          schemeAmount: sale.schemeAmount,
          footer: config.receipt.footer,
          currency: config.currency.symbol,
        },
      });
    } catch (error: any) {
      console.error('Checkout error:', error);
      res.status(400).json({ error: error.message || 'Checkout failed' });
    }
  }
);

// ==================== LIST SALES ====================
router.get('/',
  requirePermission('sale:view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { from, to, cashierId, page = '1', limit = '50' } = req.query as Record<string, string>;
      const branchId = req.user!.branchId;
      const skip = (parseInt(page) - 1) * parseInt(limit);
      const take = parseInt(limit);

      const where: any = { branchId };
      if (cashierId) where.cashierId = cashierId;
      if (from || to) {
        where.createdAt = {};
        if (from) where.createdAt.gte = new Date(from);
        if (to) where.createdAt.lte = new Date(to + 'T23:59:59');
      }

      const [sales, total] = await Promise.all([
        prisma.sale.findMany({
          where, skip, take,
          include: {
            cashier: { select: { fullName: true } },
            items: { include: { product: { select: { name: true } } } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.sale.count({ where }),
      ]);

      res.json({ data: sales, total, page: parseInt(page), limit: take });
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== PENDING CREDIT SALES ====================
router.get('/credit-pending',
  requirePermission('credit:view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const branchId = req.user!.branchId;
      const sales = await prisma.sale.findMany({
        where: { branchId, paymentMethod: 'CREDIT', paymentStatus: 'PENDING' },
        include: {
          cashier: { select: { fullName: true } },
          items: { include: { product: { select: { name: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      });
      res.json(sales);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== CONFIRM CREDIT PAYMENT ====================
router.post('/:id/confirm-credit',
  requirePermission('credit:confirm'),
  validate([
    body('paymentMethod').isIn(['CASH', 'CARD', 'MOBILE']).withMessage('Select a valid payment method'),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const { paymentMethod } = req.body;

      const sale = await prisma.sale.findUnique({ where: { id } });
      if (!sale) return res.status(404).json({ error: 'Sale not found' });
      if (sale.paymentMethod !== 'CREDIT') return res.status(400).json({ error: 'Sale is not a credit sale' });
      if (sale.paymentStatus !== 'PENDING') return res.status(400).json({ error: 'Credit is already confirmed' });

      const updated = await prisma.sale.update({
        where: { id },
        data: {
          paymentStatus: 'CONFIRMED',
          paymentMethod,
          authorizedBy: req.user!.id,
          authorizedAt: new Date(),
        },
        include: {
          cashier: { select: { fullName: true } },
          branch: { select: { name: true } },
          items: { include: { product: { select: { name: true, unit: true } } } },
        },
      });

      await createAuditLog({
        userId: req.user!.id, action: 'CONFIRM_CREDIT', entity: 'Sale',
        entityId: id, metadata: { saleNumber: sale.saleNumber, paymentMethod, total: sale.total },
      });

      res.json({
        message: 'Credit payment confirmed',
        sale: updated,
        receipt: {
          storeName: config.receipt.storeName,
          storeAddress: config.receipt.storeAddress,
          storePhone: config.receipt.storePhone,
          branchName: updated.branch.name,
          saleNumber: updated.saleNumber,
          date: updated.createdAt,
          cashierName: updated.cashier.fullName,
          items: updated.items.map((i) => ({
            name: i.product.name,
            qty: i.qty,
            price: i.sellPrice,
            discount: i.discount,
            total: i.lineTotal,
            unit: i.product.unit,
          })),
          subtotal: updated.subtotal,
          taxAmount: updated.taxAmount,
          discountTotal: updated.discountTotal,
          total: updated.total,
          paymentMethod: updated.paymentMethod,
          paymentStatus: updated.paymentStatus,
          schemeAmount: updated.schemeAmount,
          footer: config.receipt.footer,
          currency: config.currency.symbol,
        },
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Server error' });
    }
  }
);

// ==================== LOOKUP SALE BY RECEIPT NUMBER ====================
router.get('/by-number/:saleNumber',
  requirePermission('sale:return'),
  async (req: AuthRequest, res: Response) => {
    try {
      const saleNumber = String(req.params.saleNumber);
      const sale = await prisma.sale.findUnique({
        where: { saleNumber },
        include: {
          cashier: { select: { fullName: true } },
          branch: { select: { name: true } },
          items: {
            include: { product: { select: { name: true, sku: true, unit: true } } },
          },
          returns: {
            include: { items: true },
          },
        },
      });
      if (!sale) return res.status(404).json({ error: 'Receipt not found' });
      if (sale.branchId !== req.user!.branchId) {
        return res.status(403).json({ error: 'Receipt belongs to a different branch' });
      }

      // Annotate each SaleItem with how many units have already been returned
      const returnedQtyBySaleItemId: Record<string, number> = {};
      for (const ret of sale.returns) {
        for (const ri of ret.items) {
          returnedQtyBySaleItemId[ri.saleItemId] = (returnedQtyBySaleItemId[ri.saleItemId] || 0) + ri.qtyReturned;
        }
      }

      const itemsWithReturnInfo = sale.items.map((item) => ({
        ...item,
        qtyReturned: returnedQtyBySaleItemId[item.id] || 0,
        qtyReturnable: item.qty - (returnedQtyBySaleItemId[item.id] || 0),
      }));

      res.json({ ...sale, items: itemsWithReturnInfo });
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ==================== PROCESS RETURN ====================
router.post('/:id/return',
  requirePermission('sale:return'),
  validate([
    body('reason').notEmpty().trim().withMessage('Return reason is required'),
    body('items').isArray({ min: 1 }).withMessage('Select at least one item to return'),
    body('items.*.saleItemId').notEmpty(),
    body('items.*.qty').isInt({ min: 1 }),
  ]),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id) as string;
      const { reason, items: returnItems } = req.body;
      const branchId = req.user!.branchId;

      const saleReturn = await prisma.$transaction(async (tx) => {
        const sale = await tx.sale.findUnique({
          where: { id: id as string },
          include: {
            items: true,
            returns: { include: { items: true } },
          },
        });

        if (!sale) throw new Error('Sale not found');
        if (!['COMPLETED', 'PARTIALLY_RETURNED'].includes(sale.status)) {
          throw new Error('Sale cannot be returned in its current state');
        }
        if (sale.branchId !== branchId) {
          throw new Error('Sale belongs to a different branch');
        }

        // Build map of already returned qty per sale item
        const alreadyReturnedQty: Record<string, number> = {};
        for (const ret of sale.returns) {
          for (const ri of ret.items) {
            alreadyReturnedQty[ri.saleItemId] = (alreadyReturnedQty[ri.saleItemId] || 0) + ri.qtyReturned;
          }
        }

        // Validate and prepare return items
        let totalRefunded = 0;
        const returnItemsData: any[] = [];

        for (const ri of returnItems as { saleItemId: string; qty: number }[]) {
          const saleItem = sale.items.find((si) => si.id === ri.saleItemId);
          if (!saleItem) throw new Error(`Sale item ${ri.saleItemId} not found on this receipt`);

          const alreadyReturned = alreadyReturnedQty[ri.saleItemId] || 0;
          const returnable = saleItem.qty - alreadyReturned;

          if (ri.qty > returnable) {
            throw new Error(`Can only return ${returnable} unit(s) for this item (${ri.qty} requested)`);
          }

          const refundAmount = (n(saleItem.lineTotal) / saleItem.qty) * ri.qty;
          totalRefunded += refundAmount;

          returnItemsData.push({
            saleItemId: ri.saleItemId,
            productId: saleItem.productId,
            batchId: saleItem.batchId,
            qtyReturned: ri.qty,
            refundAmount,
          });

          // Restore stock to the original batch
          if (saleItem.batchId) {
            await tx.productBatch.update({
              where: { id: saleItem.batchId },
              data: { qtyOnHand: { increment: ri.qty } },
            });
          }

          // Stock movement for return
          await tx.stockMovement.create({
            data: {
              branchId,
              productId: saleItem.productId,
              batchId: saleItem.batchId,
              type: 'RETURN',
              qtyChange: ri.qty,
              refTable: 'sale_returns',
              refId: 'pending',
              reason,
              userId: req.user!.id,
            },
          });
        }

        const returnNumber = await generateSequence('RET');

        const newReturn = await tx.saleReturn.create({
          data: {
            returnNumber,
            originalSaleId: id as string,
            branchId,
            processedBy: req.user!.id,
            reason,
            totalRefunded,
            items: { create: returnItemsData },
          },
          include: {
            items: true,
          },
        });

        // Update stock movement references
        await tx.stockMovement.updateMany({
          where: { refTable: 'sale_returns', refId: 'pending', userId: req.user!.id },
          data: { refId: newReturn.id },
        });

        // Determine new sale status
        let allReturned = true;
        for (const saleItem of sale.items) {
          const prevReturned = alreadyReturnedQty[saleItem.id] || 0;
          const thisReturn = returnItems.find((ri: any) => ri.saleItemId === saleItem.id)?.qty || 0;
          if (prevReturned + thisReturn < saleItem.qty) {
            allReturned = false;
            break;
          }
        }

        await tx.sale.update({
          where: { id: id as string },
          data: { status: allReturned ? 'RETURNED' : 'PARTIALLY_RETURNED' },
        });

        return newReturn;
      });

      await createAuditLog({
        userId: req.user!.id, action: 'RETURN', entity: 'SaleReturn',
        entityId: saleReturn.id, metadata: { returnNumber: saleReturn.returnNumber, originalSaleId: id, totalRefunded: saleReturn.totalRefunded },
      });

      res.status(201).json({ message: 'Return processed successfully', saleReturn });
    } catch (error: any) {
      console.error('Return error:', error);
      res.status(400).json({ error: error.message || 'Return failed' });
    }
  }
);

// ==================== SINGLE SALE ====================
router.get('/:id', requirePermission('sale:view'), async (req: AuthRequest, res: Response) => {
  try {
    const sale = await prisma.sale.findUnique({
      where: { id: String(req.params.id) as string },
      include: {
        cashier: { select: { fullName: true } },
        branch: { select: { name: true } },
        items: { include: { product: { select: { name: true, sku: true, unit: true } } } },
        dispenseOrder: true,
        returns: { include: { items: true } },
      },
    });
    if (!sale) return res.status(404).json({ error: 'Sale not found' });
    res.json(sale);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== VOID / RETURN ====================
router.post('/:id/void',
  requirePermission('sale:void'),
  validate([body('reason').notEmpty().trim()]),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id) as string;
      const { reason } = req.body;

      await prisma.$transaction(async (tx) => {
        const sale = await tx.sale.findUnique({
          where: { id: id as string },
          include: { items: true },
        });
        if (!sale) throw new Error('Sale not found');
        if (sale.status !== 'COMPLETED') throw new Error('Sale is not in completed status');

        // Return stock
        for (const item of sale.items) {
          if (item.batchId) {
            await tx.productBatch.update({
              where: { id: item.batchId },
              data: { qtyOnHand: { increment: item.qty } },
            });
          }

          await tx.stockMovement.create({
            data: {
              branchId: sale.branchId,
              productId: item.productId,
              batchId: item.batchId,
              type: 'RETURN',
              qtyChange: item.qty,
              refTable: 'sales',
              refId: sale.id,
              reason,
              userId: req.user!.id,
            },
          });
        }

        await tx.sale.update({
          where: { id },
          data: { status: 'VOIDED' },
        });
      });

      await createAuditLog({
        userId: req.user!.id, action: 'VOID_SALE', entity: 'Sale',
        entityId: id, metadata: { reason },
      });

      res.json({ message: 'Sale voided and stock returned' });
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Server error' });
    }
  }
);

// ==================== Z REPORT (End-of-Day) ====================
router.get('/reports/z-report', requirePermission('sale:view'), async (req: AuthRequest, res: Response) => {
  try {
    const { date } = req.query as Record<string, string>;
    const branchId = req.user!.branchId;

    const targetDate = date ? new Date(date) : new Date();
    const startOfDay = new Date(targetDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(targetDate);
    endOfDay.setHours(23, 59, 59, 999);

    const sales = await prisma.sale.findMany({
      where: {
        branchId,
        status: 'COMPLETED',
        createdAt: { gte: startOfDay, lte: endOfDay },
      },
      include: { cashier: { select: { fullName: true } } },
    });

    const totalSales = sales.reduce((sum, s) => sum + n(s.total), 0);
    const totalTax = sales.reduce((sum, s) => sum + n(s.taxAmount), 0);
    const totalDiscount = sales.reduce((sum, s) => sum + n(s.discountTotal), 0);
    const totalScheme = sales.reduce((sum, s) => sum + n(s.schemeAmount), 0);
    const totalCreditPending = sales.filter((s) => s.paymentStatus === 'PENDING').reduce((sum, s) => sum + n(s.total), 0);

    // By payment method
    const byPaymentMethod: Record<string, { count: number; total: number }> = {};
    for (const s of sales) {
      if (!byPaymentMethod[s.paymentMethod]) {
        byPaymentMethod[s.paymentMethod] = { count: 0, total: 0 };
      }
      byPaymentMethod[s.paymentMethod].count++;
      byPaymentMethod[s.paymentMethod].total += n(s.total);
    }

    // By cashier
    const byCashier: Record<string, { name: string; count: number; total: number }> = {};
    for (const s of sales) {
      if (!byCashier[s.cashierId]) {
        byCashier[s.cashierId] = { name: s.cashier.fullName, count: 0, total: 0 };
      }
      byCashier[s.cashierId].count++;
      byCashier[s.cashierId].total += n(s.total);
    }

    res.json({
      date: targetDate.toISOString().slice(0, 10),
      branchId,
      transactionCount: sales.length,
      totalSales,
      totalTax,
      totalDiscount,
      totalScheme,
      totalCreditPending,
      averageTransaction: sales.length > 0 ? totalSales / sales.length : 0,
      byPaymentMethod,
      byCashier: Object.values(byCashier),
    });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
