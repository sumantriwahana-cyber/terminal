import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Portable SQL layer.
 *
 * WHY NOT PRISMA: this project must run identically in a locked-down sandbox
 * and on a VPS. Prisma requires downloading native query-engine binaries at
 * install/generate time, which fails in offline/CI-restricted environments.
 * Instead we use one small typed data-access layer over two drivers:
 *
 *   • development / preview : SQLite through Node's built-in `node:sqlite`
 *   • production            : PostgreSQL through `pg`
 *
 * Both share the same dialect-neutral schema in `db/migrations`. SQL is written
 * with `?` placeholders and translated to `$n` for PostgreSQL.
 */

export type DbDialect = 'sqlite' | 'postgres';

export interface DbClient {
  dialect: DbDialect;
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

function databaseUrl(): string {
  return process.env.DATABASE_URL?.trim() || 'file:./data/quantum.db';
}

export function dialectFromUrl(url = databaseUrl()): DbDialect {
  return url.startsWith('postgres://') || url.startsWith('postgresql://') ? 'postgres' : 'sqlite';
}

function translatePlaceholders(sql: string): string {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

function normaliseParam(v: unknown): unknown {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === undefined) return null;
  return v;
}

// ── SQLite driver ────────────────────────────────────────────────────────────
async function createSqliteClient(file: string): Promise<DbClient> {
  const { DatabaseSync } = await import('node:sqlite');
  const path = resolve(process.cwd(), file.replace(/^file:/, ''));
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  return {
    dialect: 'sqlite',
    async all<T>(sql: string, params: unknown[] = []) {
      const stmt = db.prepare(sql);
      return stmt.all(...(params.map(normaliseParam) as never[])) as T[];
    },
    async get<T>(sql: string, params: unknown[] = []) {
      const stmt = db.prepare(sql);
      const row = stmt.get(...(params.map(normaliseParam) as never[]));
      return (row ?? null) as T | null;
    },
    async run(sql: string, params: unknown[] = []) {
      const stmt = db.prepare(sql);
      const result = stmt.run(...(params.map(normaliseParam) as never[]));
      return { changes: Number(result.changes ?? 0) };
    },
    async exec(sql: string) {
      db.exec(sql);
    },
    async close() {
      db.close();
    },
  };
}

// ── PostgreSQL driver ────────────────────────────────────────────────────────
async function createPostgresClient(url: string): Promise<DbClient> {
  const pg = await import('pg');
  // BIGINT columns hold unix milliseconds. node-postgres returns int8 as a string
  // by default, which would break arithmetic and `new Date(...)`. Parse as number:
  // every timestamp in this schema is far below Number.MAX_SAFE_INTEGER.
  pg.types.setTypeParser(20, (value: string) => Number(value));
  pg.types.setTypeParser(1700, (value: string) => Number(value));

  // Managed Postgres (Supabase, Neon, RDS) terminates TLS with a provider CA that
  // is not in the container trust store. Accept the encrypted connection without
  // certificate pinning, but never disable TLS itself.
  const needsSsl =
    /(^|\?|&)sslmode=require\b/.test(url) ||
    /supabase\.(co|com|net)/.test(url) ||
    /neon\.tech|render\.com|amazonaws\.com/.test(url) ||
    process.env.DATABASE_SSL === 'true';
  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
  return {
    dialect: 'postgres',
    async all<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(translatePlaceholders(sql), params.map(normaliseParam));
      return res.rows as T[];
    },
    async get<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(translatePlaceholders(sql), params.map(normaliseParam));
      return (res.rows[0] ?? null) as T | null;
    },
    async run(sql: string, params: unknown[] = []) {
      const res = await pool.query(translatePlaceholders(sql), params.map(normaliseParam));
      return { changes: res.rowCount ?? 0 };
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async close() {
      await pool.end();
    },
  };
}

// Cache across dev hot reloads so we do not open a new SQLite handle per request.
const globalForDb = globalThis as unknown as { __quantumDb?: Promise<DbClient> };

export async function getDb(): Promise<DbClient> {
  if (!globalForDb.__quantumDb) {
    const url = databaseUrl();
    globalForDb.__quantumDb =
      dialectFromUrl(url) === 'postgres' ? createPostgresClient(url) : createSqliteClient(url);
  }
  return globalForDb.__quantumDb;
}

export async function closeDb(): Promise<void> {
  if (globalForDb.__quantumDb) {
    const db = await globalForDb.__quantumDb;
    await db.close();
    globalForDb.__quantumDb = undefined;
  }
}

export function databaseUrlForLog(): string {
  const url = databaseUrl();
  // Never print credentials.
  return url.replace(/(:\/\/[^:]+:)[^@]+@/, '$1***@');
}

export function hasDatabaseConfig(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim() || true);
}

export const now = () => Date.now();
export const newId = () => crypto.randomUUID();
