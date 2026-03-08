import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../utils/config';
import { AuthRequest, AuthUser, Role } from '../types';

export function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, config.jwt.secret) as AuthUser;
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/** Require one of the specified roles */
export function authorize(...roles: Role[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}

/** Check specific permission (more granular than role-based) */
export const PERMISSIONS: Record<string, Role[]> = {
  // Product management
  'product:create': ['ADMIN'],
  'product:edit': ['ADMIN'],
  'product:delete': ['ADMIN'],
  'product:view_all': ['ADMIN', 'PHARMACIST', 'MANAGER'],
  'product:view_otc': ['ADMIN', 'PHARMACIST', 'OTC_CASHIER', 'MANAGER'],

  // Sales
  'sale:create': ['ADMIN', 'OTC_CASHIER', 'MANAGER'],
  'sale:void': ['ADMIN', 'MANAGER'],
  'sale:return': ['ADMIN', 'MANAGER', 'OTC_CASHIER'],
  'sale:view': ['ADMIN', 'OTC_CASHIER', 'MANAGER'],

  // Credit sales
  'credit:view': ['ADMIN', 'OTC_CASHIER', 'MANAGER'],
  'credit:confirm': ['ADMIN', 'MANAGER'],

  // Dispense
  'dispense:create': ['ADMIN', 'PHARMACIST'],
  'dispense:send': ['ADMIN', 'PHARMACIST'],
  'dispense:view': ['ADMIN', 'PHARMACIST', 'OTC_CASHIER', 'MANAGER'],

  // Inventory
  'stock:adjust': ['ADMIN'],
  'stock:receive': ['ADMIN'],
  'stock:transfer': ['ADMIN', 'MANAGER'],
  'stock:view': ['ADMIN', 'PHARMACIST', 'OTC_CASHIER', 'MANAGER'],

  // Stock take
  'stocktake:initiate': ['ADMIN'],
  'stocktake:count': ['ADMIN', 'MANAGER', 'OTC_CASHIER', 'PHARMACIST'],
  'stocktake:close': ['ADMIN'],

  // Reports
  'report:sales': ['ADMIN', 'MANAGER'],
  'report:inventory': ['ADMIN', 'MANAGER', 'PHARMACIST'],
  'report:audit': ['ADMIN'],
  'report:dispense': ['ADMIN', 'PHARMACIST', 'MANAGER'],

  // Users
  'user:manage': ['ADMIN'],
  'user:view': ['ADMIN', 'MANAGER'],

  // Branches
  'branch:manage': ['ADMIN'],

  // Suppliers
  'supplier:manage': ['ADMIN'],

  // Discount
  'discount:unlimited': ['ADMIN', 'MANAGER'],
  'discount:limited': ['OTC_CASHIER'],
};

export function requirePermission(permission: string) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const allowedRoles = PERMISSIONS[permission];
    if (!allowedRoles || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: `Permission denied: ${permission}` });
    }
    next();
  };
}
