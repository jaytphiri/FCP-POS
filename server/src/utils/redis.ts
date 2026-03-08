import Redis from 'ioredis';
import { config } from './config';
import { childLogger } from './logger';

const log = childLogger('redis');

// Single shared Redis client — used by BullMQ workers and cache layer
export const redis = new Redis(config.redis.url, {
  maxRetriesPerRequest: null, // required by BullMQ
  enableReadyCheck: false,
  lazyConnect: false,
  retryStrategy: (times: number) => {
    if (times > 10) {
      log.error('Redis: max retries reached, giving up');
      return null;
    }
    const delay = Math.min(times * 200, 3000);
    log.warn({ attempt: times }, 'Redis: reconnecting...');
    return delay;
  },
});

// Separate connection for BullMQ subscribers (requires its own connection)
export function newRedisConnection() {
  return new Redis(config.redis.url, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

redis.on('connect', () => log.info('Redis connected'));
redis.on('error', (err) => log.error({ err }, 'Redis error'));

// ── Cache helpers ────────────────────────────────────────────────────────────

const CACHE_TTL_SECONDS = 300; // 5 minutes default

export async function cacheGet<T>(key: string): Promise<T | null> {
  const raw = await redis.get(key);
  return raw ? (JSON.parse(raw) as T) : null;
}

export async function cacheSet(key: string, value: unknown, ttl = CACHE_TTL_SECONDS) {
  await redis.set(key, JSON.stringify(value), 'EX', ttl);
}

export async function cacheDel(key: string) {
  await redis.del(key);
}

/** Invalidate all keys matching a pattern (uses SCAN, not KEYS) */
export async function cacheInvalidatePattern(pattern: string) {
  let cursor = '0';
  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
    cursor = nextCursor;
    if (keys.length > 0) await redis.del(...keys);
  } while (cursor !== '0');
}

/** Check Redis health — returns true if reachable */
export async function redisHealthCheck(): Promise<boolean> {
  try {
    const reply = await redis.ping();
    return reply === 'PONG';
  } catch {
    return false;
  }
}
