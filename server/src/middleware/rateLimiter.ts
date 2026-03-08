import rateLimit from 'express-rate-limit';
import { config } from '../utils/config';

/** General API limit — 300 requests per minute per IP */
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
  skip: () => config.isDev, // no rate limiting in development
});

/** Strict limiter for auth endpoints — prevents brute-force */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait 15 minutes and try again.' },
  skipSuccessfulRequests: true,
});

/** Analytics/report endpoints — these can be heavy, limit to 60/min */
export const reportLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Report request limit exceeded. Please wait a moment.' },
  skip: () => config.isDev,
});
