export type Role = 'ADMIN' | 'PHARMACIST' | 'OTC_CASHIER' | 'MANAGER';
export type DispenseStatus = 'DRAFT' | 'SENT_TO_OTC' | 'COMPLETED' | 'CANCELLED';

export interface User {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  branchId: string;
  branchName: string;
}

export interface Branch {
  id: string;
  name: string;
  city: string;
  address: string;
  phone: string;
}

export interface Category {
  id: string;
  name: string;
}

export interface ProductBatch {
  id: string;
  batchNo: string;
  expiryDate: string | null;
  qtyOnHand: number;
  costPrice: number;
}

export interface Product {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  genericName: string | null;
  categoryId: string | null;
  category: Category | null;
  otcVisible: boolean;
  isRestricted: boolean;
  requiresPrescription: boolean;
  unit: string;
  costPrice: number;
  markupPercent: number;
  defaultSellPrice: number;
  taxRate: number | null;
  expiryAlertDays: number | null;
  isActive: boolean;
  batches: ProductBatch[];
  totalStock: number;
  effectivePrice: number;
}

export interface CartItem {
  productId: string;
  productName: string;
  batchId?: string;
  qty: number;
  sellPrice: number;
  costPrice: number;
  discount: number;
  taxRate: number;
  unit: string;
  isFromDispense: boolean;
  maxQty: number;
  schemePrice?: number; // medical scheme coverage per unit (dispense orders only)
}

export interface DispenseOrder {
  id: string;
  orderNumber: string;
  branchId: string;
  pharmacistId: string;
  patientName: string;
  patientPhone: string | null;
  patientAge: number | null;
  patientId: string | null;
  prescriberName: string | null;
  schemeName: string | null;
  schemeMemberNo: string | null;
  notes: string | null;
  status: DispenseStatus;
  createdAt: string;
  items: DispenseItem[];
  pharmacist: { fullName: string };
}

export interface DispenseItem {
  id: string;
  productId: string;
  qtyRequested: number;
  qtyFulfilled: number;
  dosageInstructions: string | null;
  lockedPrice: number;     // shop / retail price
  schemePrice: number;     // amount medical scheme covers (0 = no scheme)
  product: { name: string; sku: string; unit: string; defaultSellPrice?: number };
}

export interface Sale {
  id: string;
  saleNumber: string;
  total: number;
  subtotal: number;
  taxAmount: number;
  discountTotal: number;
  schemeAmount: number;
  paymentMethod: string;
  paymentStatus: string;   // PAID | PENDING | CONFIRMED
  authorizedBy: string | null;
  authorizedAt: string | null;
  status: string;
  customerName: string | null;
  createdAt: string;
  cashier: { fullName: string };
  items: SaleItem[];
}

export interface SaleItem {
  id: string;
  productId: string;
  batchId: string | null;
  qty: number;
  sellPrice: number;
  discount: number;
  lineTotal: number;
  qtyReturned?: number;
  qtyReturnable?: number;
  product: { name: string; sku: string; unit?: string };
}

export interface SaleReturn {
  id: string;
  returnNumber: string;
  originalSaleId: string;
  processedBy: string;
  reason: string;
  totalRefunded: number;
  createdAt: string;
  items: SaleReturnItem[];
}

export interface SaleReturnItem {
  id: string;
  saleItemId: string;
  productId: string;
  qtyReturned: number;
  refundAmount: number;
}

export interface ReceiptData {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  branchName: string;
  saleNumber: string;
  date: string;
  cashierName: string;
  items: { name: string; qty: number; price: number; discount: number; total: number; unit?: string }[];
  subtotal: number;
  taxAmount: number;
  discountTotal: number;
  total: number;
  schemeAmount?: number;
  paymentMethod: string;
  paymentStatus?: string;
  footer: string;
  currency: string;
}

export interface AppConfig {
  currency: { code: string; symbol: string };
  tax: { defaultRate: number };
  receipt: { storeName: string; storeAddress: string; storePhone: string; footer: string };
  maxCashierDiscount: number;
}
