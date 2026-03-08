/**
 * Safely convert a PostgreSQL Decimal (which arrives as a string) or any
 * value to a JS number before arithmetic / .toFixed() calls.
 */
export const n = (v: any): number =>
  v == null ? 0 : typeof v === 'number' ? v : parseFloat(v) || 0;
