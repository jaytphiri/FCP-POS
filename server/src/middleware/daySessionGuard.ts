import { Response, NextFunction } from 'express';
import prisma from '../utils/db';
import { AuthRequest } from '../types';

/**
 * Middleware that blocks sale/dispense operations unless
 * a DaySession is OPEN for the user's branch.
 */
export async function requireOpenDay(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const branchId = req.user?.branchId;
    if (!branchId) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const openDay = await prisma.daySession.findFirst({
      where: { branchId, status: 'OPEN' },
    });

    if (!openDay) {
      return res.status(403).json({
        error: 'No open day session. Please complete Start of Day before making sales.',
        code: 'DAY_NOT_OPEN',
      });
    }

    // Attach day session to request for downstream use
    (req as any).daySession = openDay;
    next();
  } catch (error) {
    console.error('Day session guard error:', error);
    res.status(500).json({ error: 'Server error' });
  }
}
