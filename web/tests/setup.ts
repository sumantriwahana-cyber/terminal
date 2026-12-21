import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Deterministic, isolated environment for unit tests.
(process.env as Record<string, string>).NODE_ENV = 'test';
process.env.AUTH_SECRET = 'test-secret-value-with-at-least-32-characters';
process.env.DATABASE_URL = `file:${join(tmpdir(), `quantum-test-${process.pid}.db`)}`;
process.env.MARKET_DATA_PROVIDERS = 'synthetic';
process.env.APP_URL = 'http://localhost:3000';
