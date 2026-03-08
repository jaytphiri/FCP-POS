import { beforeAll, afterAll } from 'vitest';
import { execSync } from 'child_process';
import path from 'path';

// Use a test database
process.env.DATABASE_URL = 'file:./test.db';
process.env.JWT_SECRET = 'test-secret';
process.env.NODE_ENV = 'test';

beforeAll(async () => {
  // Push schema to test DB (no migrations for tests, just push)
  execSync('npx prisma db push --force-reset --accept-data-loss', {
    cwd: path.resolve(__dirname, '../..'),
    env: { ...process.env, DATABASE_URL: 'file:./test.db' },
    stdio: 'pipe',
  });
});
