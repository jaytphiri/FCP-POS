import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database...');

  // Create branch
  const branch = await prisma.branch.upsert({
    where: { id: 'branch-main' },
    update: {},
    create: {
      id: 'branch-main',
      name: 'Main Branch',
      city: 'Nairobi',
      address: '123 Kenyatta Avenue',
      phone: '+254-700-000000',
    },
  });

  const branch2 = await prisma.branch.upsert({
    where: { id: 'branch-westlands' },
    update: {},
    create: {
      id: 'branch-westlands',
      name: 'Westlands Branch',
      city: 'Nairobi',
      address: '456 Westlands Road',
      phone: '+254-700-111111',
    },
  });

  // Create users
  const passwordHash = await bcrypt.hash('password123', 12);

  await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: {
      username: 'admin',
      passwordHash,
      fullName: 'System Administrator',
      role: 'ADMIN',
      branchId: branch.id,
    },
  });

  await prisma.user.upsert({
    where: { username: 'pharmacist' },
    update: {},
    create: {
      username: 'pharmacist',
      passwordHash,
      fullName: 'Dr. Jane Pharmacist',
      role: 'PHARMACIST',
      branchId: branch.id,
    },
  });

  await prisma.user.upsert({
    where: { username: 'cashier' },
    update: {},
    create: {
      username: 'cashier',
      passwordHash,
      fullName: 'John Cashier',
      role: 'OTC_CASHIER',
      branchId: branch.id,
    },
  });

  await prisma.user.upsert({
    where: { username: 'manager' },
    update: {},
    create: {
      username: 'manager',
      passwordHash,
      fullName: 'Mary Manager',
      role: 'MANAGER',
      branchId: branch.id,
    },
  });

  // Create categories
  const categories = await Promise.all([
    prisma.category.upsert({ where: { name: 'Pain Relief' }, update: {}, create: { name: 'Pain Relief' } }),
    prisma.category.upsert({ where: { name: 'Antibiotics' }, update: {}, create: { name: 'Antibiotics' } }),
    prisma.category.upsert({ where: { name: 'Vitamins & Supplements' }, update: {}, create: { name: 'Vitamins & Supplements' } }),
    prisma.category.upsert({ where: { name: 'First Aid' }, update: {}, create: { name: 'First Aid' } }),
    prisma.category.upsert({ where: { name: 'Cold & Flu' }, update: {}, create: { name: 'Cold & Flu' } }),
    prisma.category.upsert({ where: { name: 'Skincare' }, update: {}, create: { name: 'Skincare' } }),
    prisma.category.upsert({ where: { name: 'Prescription Medications' }, update: {}, create: { name: 'Prescription Medications' } }),
    prisma.category.upsert({ where: { name: 'Baby Care' }, update: {}, create: { name: 'Baby Care' } }),
    prisma.category.upsert({ where: { name: 'Medical Devices' }, update: {}, create: { name: 'Medical Devices' } }),
  ]);

  const catMap: Record<string, string> = {};
  for (const c of categories) catMap[c.name] = c.id;

  // Create supplier
  const supplier = await prisma.supplier.upsert({
    where: { id: 'supplier-main' },
    update: {},
    create: {
      id: 'supplier-main',
      name: 'MedSupply Kenya Ltd',
      contact: 'James Supplier',
      phone: '+254-700-999999',
      email: 'orders@medsupply.co.ke',
      address: 'Industrial Area, Nairobi',
    },
  });

  // Create products
  const products = [
    // OTC Products
    { sku: 'PAR-500', barcode: '8901234560001', name: 'Paracetamol 500mg (20 tabs)', category: 'Pain Relief', price: 50, otcVisible: true, isRestricted: false },
    { sku: 'IBU-400', barcode: '8901234560002', name: 'Ibuprofen 400mg (10 tabs)', category: 'Pain Relief', price: 80, otcVisible: true, isRestricted: false },
    { sku: 'ASP-300', barcode: '8901234560003', name: 'Aspirin 300mg (20 tabs)', category: 'Pain Relief', price: 60, otcVisible: true, isRestricted: false },
    { sku: 'VIT-C', barcode: '8901234560004', name: 'Vitamin C 1000mg (30 tabs)', category: 'Vitamins & Supplements', price: 250, otcVisible: true, isRestricted: false },
    { sku: 'VIT-D3', barcode: '8901234560005', name: 'Vitamin D3 1000IU (60 caps)', category: 'Vitamins & Supplements', price: 450, otcVisible: true, isRestricted: false },
    { sku: 'BAND-STD', barcode: '8901234560006', name: 'Band-Aid Standard (20 pcs)', category: 'First Aid', price: 150, otcVisible: true, isRestricted: false },
    { sku: 'COT-WOOL', barcode: '8901234560007', name: 'Cotton Wool Roll (100g)', category: 'First Aid', price: 80, otcVisible: true, isRestricted: false },
    { sku: 'CLD-FLU', barcode: '8901234560008', name: 'Cold & Flu Relief (10 tabs)', category: 'Cold & Flu', price: 120, otcVisible: true, isRestricted: false },
    { sku: 'COU-SYR', barcode: '8901234560009', name: 'Cough Syrup (100ml)', category: 'Cold & Flu', price: 200, otcVisible: true, isRestricted: false },
    { sku: 'VAS-PJ', barcode: '8901234560010', name: 'Petroleum Jelly (250ml)', category: 'Skincare', price: 180, otcVisible: true, isRestricted: false },
    { sku: 'SYR-5ML', barcode: '8901234560011', name: 'Syringe 5ml (single)', category: 'Medical Devices', price: 20, otcVisible: true, isRestricted: false, unit: 'pcs' },
    { sku: 'ORS-PKT', barcode: '8901234560012', name: 'ORS Sachets (10 pack)', category: 'Baby Care', price: 100, otcVisible: true, isRestricted: false },

    // Prescription / Restricted Products
    { sku: 'AMX-500', barcode: '8901234560020', name: 'Amoxicillin 500mg (21 caps)', category: 'Antibiotics', price: 350, otcVisible: false, isRestricted: true, requiresPrescription: true },
    { sku: 'AZI-250', barcode: '8901234560021', name: 'Azithromycin 250mg (6 tabs)', category: 'Antibiotics', price: 500, otcVisible: false, isRestricted: true, requiresPrescription: true },
    { sku: 'MET-500', barcode: '8901234560022', name: 'Metformin 500mg (30 tabs)', category: 'Prescription Medications', price: 280, otcVisible: false, isRestricted: true, requiresPrescription: true },
    { sku: 'AML-5', barcode: '8901234560023', name: 'Amlodipine 5mg (30 tabs)', category: 'Prescription Medications', price: 320, otcVisible: false, isRestricted: true, requiresPrescription: true },
    { sku: 'OME-20', barcode: '8901234560024', name: 'Omeprazole 20mg (14 caps)', category: 'Prescription Medications', price: 220, otcVisible: false, isRestricted: true, requiresPrescription: true },
    { sku: 'CIP-500', barcode: '8901234560025', name: 'Ciprofloxacin 500mg (10 tabs)', category: 'Antibiotics', price: 400, otcVisible: false, isRestricted: true, requiresPrescription: true },
  ];

  for (const p of products) {
    const product = await prisma.product.upsert({
      where: { sku: p.sku },
      update: {},
      create: {
        sku: p.sku,
        barcode: p.barcode,
        name: p.name,
        categoryId: catMap[p.category],
        defaultSellPrice: p.price,
        otcVisible: p.otcVisible,
        isRestricted: p.isRestricted,
        requiresPrescription: (p as any).requiresPrescription || false,
        unit: (p as any).unit || 'pcs',
      },
    });

    // Create stock batches for main branch
    const existingBatch = await prisma.productBatch.findFirst({
      where: { productId: product.id, branchId: branch.id },
    });

    if (!existingBatch) {
      const expiryDate = new Date();
      expiryDate.setMonth(expiryDate.getMonth() + 18); // 18 months from now

      await prisma.productBatch.create({
        data: {
          productId: product.id,
          branchId: branch.id,
          batchNo: `BATCH-001`,
          expiryDate,
          qtyOnHand: 100,
          costPrice: p.price * 0.6, // 60% of sell price as cost
          supplierId: supplier.id,
        },
      });

      // Create a near-expiry batch for some products
      if (p.sku === 'PAR-500' || p.sku === 'AMX-500') {
        const nearExpiry = new Date();
        nearExpiry.setDate(nearExpiry.getDate() + 45); // 45 days from now

        await prisma.productBatch.create({
          data: {
            productId: product.id,
            branchId: branch.id,
            batchNo: `BATCH-EXPIRING`,
            expiryDate: nearExpiry,
            qtyOnHand: 20,
            costPrice: p.price * 0.5,
            supplierId: supplier.id,
          },
        });
      }
    }

    // Create reorder rules
    await prisma.reorderRule.upsert({
      where: { productId_branchId: { productId: product.id, branchId: branch.id } },
      update: {},
      create: {
        productId: product.id,
        branchId: branch.id,
        minStock: 10,
        reorderPoint: 20,
        reorderQty: 50,
      },
    });
  }

  console.log('Seed completed successfully!');
  console.log('');
  console.log('Default users:');
  console.log('  admin / password123 (ADMIN)');
  console.log('  pharmacist / password123 (PHARMACIST)');
  console.log('  cashier / password123 (OTC_CASHIER)');
  console.log('  manager / password123 (MANAGER)');
}

main()
  .catch((e) => {
    console.error('Seed error:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
