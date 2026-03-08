import { Request } from 'express';

export type Role = 'ADMIN' | 'PHARMACIST' | 'OTC_CASHIER' | 'MANAGER';

export interface AuthUser {
  id: string;
  username: string;
  role: Role;
  branchId: string;
  fullName: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export type DispenseStatus = 'DRAFT' | 'SENT_TO_OTC' | 'COMPLETED' | 'CANCELLED';

export type StockMovementType =
  | 'SALE'
  | 'RETURN'
  | 'RECEIVING'
  | 'ADJUSTMENT'
  | 'STOCK_TAKE_VARIANCE'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN';

export type PaymentMethod = 'CASH' | 'CARD' | 'MOBILE' | 'SPLIT';

export interface SplitPayment {
  cash?: number;
  card?: number;
  mobile?: number;
}

export interface CartItem {
  productId: string;
  batchId?: string;
  qty: number;
  sellPrice: number;
  costPrice: number;
  discount: number;
  taxRate: number;
  isFromDispense: boolean;
}

export interface ReceiptData {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  branchName: string;
  saleNumber: string;
  date: string;
  cashierName: string;
  items: {
    name: string;
    qty: number;
    price: number;
    discount: number;
    total: number;
  }[];
  subtotal: number;
  taxAmount: number;
  discountTotal: number;
  total: number;
  paymentMethod: string;
  paymentDetails?: SplitPayment;
  footer: string;
}
