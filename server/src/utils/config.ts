import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

// Detect pkg-compiled exe
const isPkg = !!(process as any).pkg;
export const APP_ROOT = isPkg
  ? path.dirname(process.execPath)
  : path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(APP_ROOT, '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

// ── Environment schema (fails fast on missing/invalid values) ──────────────
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().default('3000'),
  HOST: z.string().default('0.0.0.0'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  REDIS_URL: z.string().default('redis://localhost:6379'),

  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters for security'),
  JWT_EXPIRES_IN: z.string().default('12h'),

  DEFAULT_CURRENCY: z.string().default('KES'),
  DEFAULT_CURRENCY_SYMBOL: z.string().default('KSh'),
  DEFAULT_TAX_RATE: z.string().default('0.16'),
  DEFAULT_TIMEZONE: z.string().default('Africa/Nairobi'),

  RECEIPT_STORE_NAME: z.string().default('FCP Pharmacy'),
  RECEIPT_STORE_ADDRESS: z.string().default(''),
  RECEIPT_STORE_PHONE: z.string().default(''),
  RECEIPT_STORE_FOOTER: z.string().default('Thank you for choosing us.'),

  EXPIRY_ALERT_DAYS: z.string().default('90'),
  MAX_CASHIER_DISCOUNT: z.string().default('5'),
  PRINT_AGENT_PORT: z.string().default('9100'),

  BACKUP_DIR: z.string().default('./backups'),
  BACKUP_RETENTION_DAYS: z.string().default('30'),

  // Queue dashboard (optional basic auth)
  QUEUE_DASHBOARD_USER: z.string().default('admin'),
  QUEUE_DASHBOARD_PASS: z.string().default(''),

  // Analytics pipeline
  ANALYTICS_FORECAST_LOOKBACK_DAYS: z.string().default('30'),

  CORS_ORIGIN: z.string().default('*'),
});

let parsedEnv: z.infer<typeof envSchema>;
try {
  parsedEnv = envSchema.parse(process.env);
} catch (err: any) {
  // Print clear validation errors and exit — don't start a broken server
  console.error('[CONFIG] Environment validation failed:');
  if (err instanceof z.ZodError) {
    err.errors.forEach((e: z.ZodIssue) => console.error(`  ${e.path.join('.')}: ${e.message}`));
  }
  process.exit(1);
}

export const config = {
  nodeEnv: parsedEnv.NODE_ENV,
  port: parseInt(parsedEnv.PORT, 10),
  host: parsedEnv.HOST,

  database: {
    url: parsedEnv.DATABASE_URL,
  },

  redis: {
    url: parsedEnv.REDIS_URL,
  },

  jwt: {
    secret: parsedEnv.JWT_SECRET,
    expiresIn: parsedEnv.JWT_EXPIRES_IN,
  },

  currency: {
    code: parsedEnv.DEFAULT_CURRENCY,
    symbol: parsedEnv.DEFAULT_CURRENCY_SYMBOL,
  },

  tax: {
    defaultRate: parseFloat(parsedEnv.DEFAULT_TAX_RATE),
  },

  timezone: parsedEnv.DEFAULT_TIMEZONE,

  receipt: {
    storeName: parsedEnv.RECEIPT_STORE_NAME,
    storeAddress: parsedEnv.RECEIPT_STORE_ADDRESS,
    storePhone: parsedEnv.RECEIPT_STORE_PHONE,
    footer: parsedEnv.RECEIPT_STORE_FOOTER,
  },

  expiryAlertDays: parseInt(parsedEnv.EXPIRY_ALERT_DAYS, 10),
  maxCashierDiscount: parseFloat(parsedEnv.MAX_CASHIER_DISCOUNT),
  printAgentPort: parseInt(parsedEnv.PRINT_AGENT_PORT, 10),

  backup: {
    dir: parsedEnv.BACKUP_DIR,
    retentionDays: parseInt(parsedEnv.BACKUP_RETENTION_DAYS, 10),
  },

  queueDashboard: {
    user: parsedEnv.QUEUE_DASHBOARD_USER,
    pass: parsedEnv.QUEUE_DASHBOARD_PASS,
  },

  analytics: {
    forecastLookbackDays: parseInt(parsedEnv.ANALYTICS_FORECAST_LOOKBACK_DAYS, 10),
  },

  corsOrigin: parsedEnv.CORS_ORIGIN,
  isDev: parsedEnv.NODE_ENV === 'development',
  isProd: parsedEnv.NODE_ENV === 'production',
};
