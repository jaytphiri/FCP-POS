import { create } from 'zustand';
import { CartItem } from '../types';

interface CartState {
  items: CartItem[];
  dispenseOrderId: string | null;
  customerName: string;
  addItem: (item: CartItem) => void;
  removeItem: (productId: string) => void;
  updateQty: (productId: string, qty: number) => void;
  updateDiscount: (productId: string, discount: number) => void;
  clearCart: () => void;
  setDispenseOrder: (orderId: string | null) => void;
  setCustomerName: (name: string) => void;
  getSubtotal: () => number;
  getTaxTotal: () => number;
  getDiscountTotal: () => number;
  getTotal: () => number;
}

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  dispenseOrderId: null,
  customerName: '',

  addItem: (item) => {
    const existing = get().items.find((i) => i.productId === item.productId);
    if (existing) {
      set({
        items: get().items.map((i) =>
          i.productId === item.productId
            ? { ...i, qty: Math.min(i.qty + item.qty, i.maxQty) }
            : i
        ),
      });
    } else {
      set({ items: [...get().items, item] });
    }
  },

  removeItem: (productId) => {
    set({ items: get().items.filter((i) => i.productId !== productId) });
  },

  updateQty: (productId, qty) => {
    set({
      items: get().items.map((i) =>
        i.productId === productId ? { ...i, qty: Math.min(Math.max(1, qty), i.maxQty) } : i
      ),
    });
  },

  updateDiscount: (productId, discount) => {
    set({
      items: get().items.map((i) =>
        i.productId === productId ? { ...i, discount: Math.max(0, discount) } : i
      ),
    });
  },

  clearCart: () => {
    set({ items: [], dispenseOrderId: null, customerName: '' });
  },

  setDispenseOrder: (orderId) => set({ dispenseOrderId: orderId }),
  setCustomerName: (name) => set({ customerName: name }),

  getSubtotal: () => get().items.reduce((sum, i) => sum + i.sellPrice * i.qty, 0),
  getTaxTotal: () => get().items.reduce((sum, i) => sum + (i.sellPrice * i.qty - i.discount) * i.taxRate, 0),
  getDiscountTotal: () => get().items.reduce((sum, i) => sum + i.discount, 0),
  getTotal: () => {
    const items = get().items;
    return items.reduce((sum, i) => {
      const lineSubtotal = i.sellPrice * i.qty - i.discount;
      const lineTax = lineSubtotal * i.taxRate;
      return sum + lineSubtotal + lineTax;
    }, 0);
  },
}));
