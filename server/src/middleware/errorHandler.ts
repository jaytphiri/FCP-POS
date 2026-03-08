import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { childLogger } from '../utils/logger';

const log = childLogger('errorHandler');

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  // Prisma-specific errors — translate to meaningful HTTP responses
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case 'P2002':
        return res.status(409).json({ error: 'A record with that value already exists.' });
      case 'P2025':
        return res.status(404).json({ error: 'Record not found.' });
      case 'P2003':
        return res.status(400).json({ error: 'Related record not found.' });
      default:
        log.warn({ code: err.code, meta: err.meta }, 'Prisma known error');
        return res.status(400).json({ error: 'Database operation failed.' });
    }
  }

  if (err instanceof Prisma.PrismaClientValidationError) {
    return res.status(400).json({ error: 'Invalid data provided.' });
  }

  // Generic Error
  if (err instanceof Error) {
    // Don't log business logic errors as errors — only real surprises
    const statusCode = (err as any).statusCode ?? 500;
    if (statusCode >= 500) {
      log.error({ err: err.message, stack: err.stack, path: req.path }, 'Unhandled error');
    }
    return res.status(statusCode).json({ error: err.message });
  }

  log.error({ err, path: req.path }, 'Unknown error type');
  res.status(500).json({ error: 'An unexpected error occurred.' });
}
