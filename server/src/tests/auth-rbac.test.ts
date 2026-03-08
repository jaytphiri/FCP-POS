import { describe, it, expect, beforeAll } from 'vitest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';
import { PERMISSIONS } from '../middleware/auth';

const prisma = new PrismaClient({ datasources: { db: { url: 'file:./test.db' } } });

let adminToken: string;
let pharmacistToken: string;
let cashierToken: string;

async function createTestUsers() {
  const hash = await bcrypt.hash('test123', 10);

  const branch = await prisma.branch.create({
    data: { name: 'Test Branch', city: 'Test' },
  });

  const admin = await prisma.user.create({
    data: { username: 'test_admin', passwordHash: hash, fullName: 'Test Admin', role: 'ADMIN', branchId: branch.id },
  });
  const pharmacist = await prisma.user.create({
    data: { username: 'test_pharmacist', passwordHash: hash, fullName: 'Test Pharmacist', role: 'PHARMACIST', branchId: branch.id },
  });
  const cashier = await prisma.user.create({
    data: { username: 'test_cashier', passwordHash: hash, fullName: 'Test Cashier', role: 'OTC_CASHIER', branchId: branch.id },
  });

  adminToken = jwt.sign(
    { id: admin.id, username: admin.username, role: admin.role, branchId: admin.branchId, fullName: admin.fullName },
    'test-secret'
  );
  pharmacistToken = jwt.sign(
    { id: pharmacist.id, username: pharmacist.username, role: pharmacist.role, branchId: pharmacist.branchId, fullName: pharmacist.fullName },
    'test-secret'
  );
  cashierToken = jwt.sign(
    { id: cashier.id, username: cashier.username, role: cashier.role, branchId: cashier.branchId, fullName: cashier.fullName },
    'test-secret'
  );

  return { branch, admin, pharmacist, cashier };
}

describe('Auth & RBAC', () => {
  let testData: Awaited<ReturnType<typeof createTestUsers>>;

  beforeAll(async () => {
    testData = await createTestUsers();
  });

  it('should generate valid JWT tokens', () => {
    const decoded = jwt.verify(adminToken, 'test-secret') as any;
    expect(decoded.role).toBe('ADMIN');
    expect(decoded.username).toBe('test_admin');
  });

  it('should reject invalid tokens', () => {
    expect(() => jwt.verify('invalid-token', 'test-secret')).toThrow();
  });

  it('should hash passwords correctly', async () => {
    const hash = await bcrypt.hash('test123', 10);
    const valid = await bcrypt.compare('test123', hash);
    const invalid = await bcrypt.compare('wrong', hash);
    expect(valid).toBe(true);
    expect(invalid).toBe(false);
  });

  it('ADMIN should have full permission set', () => {
    const adminPerms = Object.entries(PERMISSIONS)
      .filter(([_, roles]) => (roles as string[]).includes('ADMIN'))
      .map(([perm]) => perm);

    expect(adminPerms).toContain('product:create');
    expect(adminPerms).toContain('product:edit');
    expect(adminPerms).toContain('product:delete');
    expect(adminPerms).toContain('user:manage');
    expect(adminPerms).toContain('stock:adjust');
    expect(adminPerms).toContain('stocktake:initiate');
    expect(adminPerms).toContain('report:audit');
  });

  it('OTC_CASHIER should NOT have product management permissions', () => {
    const cashierPerms = Object.entries(PERMISSIONS)
      .filter(([_, roles]) => (roles as string[]).includes('OTC_CASHIER'))
      .map(([perm]) => perm);

    expect(cashierPerms).not.toContain('product:create');
    expect(cashierPerms).not.toContain('product:edit');
    expect(cashierPerms).not.toContain('product:delete');
    expect(cashierPerms).not.toContain('user:manage');
    expect(cashierPerms).not.toContain('stock:adjust');
  });

  it('PHARMACIST should NOT have stock adjustment permissions', () => {
    const pharmacistPerms = Object.entries(PERMISSIONS)
      .filter(([_, roles]) => (roles as string[]).includes('PHARMACIST'))
      .map(([perm]) => perm);

    expect(pharmacistPerms).toContain('dispense:create');
    expect(pharmacistPerms).toContain('product:view_all');
    expect(pharmacistPerms).not.toContain('stock:adjust');
    expect(pharmacistPerms).not.toContain('user:manage');
  });

  it('OTC_CASHIER should have sale creation permission', () => {
    expect(PERMISSIONS['sale:create']).toContain('OTC_CASHIER');
  });

  it('OTC_CASHIER should NOT have sale void permission', () => {
    expect(PERMISSIONS['sale:void']).not.toContain('OTC_CASHIER');
  });
});

describe('Product Visibility', () => {
  beforeAll(async () => {
    // Create test products individually (SQLite doesn't support skipDuplicates)
    const existing = await prisma.product.findFirst({ where: { sku: 'TEST-OTC-1' } });
    if (!existing) {
      await prisma.product.create({
        data: { sku: 'TEST-OTC-1', name: 'OTC Product', defaultSellPrice: 100, otcVisible: true, isRestricted: false },
      });
      await prisma.product.create({
        data: { sku: 'TEST-RX-1', name: 'Restricted Product', defaultSellPrice: 500, otcVisible: false, isRestricted: true, requiresPrescription: true },
      });
    }
  });

  it('should correctly flag OTC-visible products', async () => {
    const otcProducts = await prisma.product.findMany({
      where: { otcVisible: true, isRestricted: false },
    });
    const otcNames = otcProducts.map((p) => p.name);
    expect(otcNames).toContain('OTC Product');
    expect(otcNames).not.toContain('Restricted Product');
  });

  it('should correctly flag restricted products', async () => {
    const restricted = await prisma.product.findMany({
      where: { isRestricted: true },
    });
    expect(restricted.length).toBeGreaterThan(0);
    expect(restricted.every((p) => p.otcVisible === false)).toBe(true);
  });

  it('pharmacist query should see all products', async () => {
    const allProducts = await prisma.product.findMany({ where: { isActive: true } });
    expect(allProducts.length).toBeGreaterThanOrEqual(2);
  });

  it('cashier query should only see OTC products', async () => {
    const otcOnly = await prisma.product.findMany({
      where: { isActive: true, otcVisible: true, isRestricted: false },
    });
    for (const p of otcOnly) {
      expect(p.isRestricted).toBe(false);
      expect(p.otcVisible).toBe(true);
    }
  });
});
