import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { SQLITE_SCHEMA_SQL } from "@/lib/db/schema";
import { seedDatabase } from "@/lib/db/seed";

let cachedDb: Database.Database | null = null;
let cachedPath: string | null = null;
let writeEpoch = 1;

/**
 * Increments the in-process mutation counter so read caches invalidate
 * immediately after any write operation.
 */
export function bumpDataVersion(): number {
  writeEpoch += 1;
  return writeEpoch;
}

/**
 * Returns a composite cache version combining the in-process write epoch
 * and SQLite's own file change counter (`PRAGMA data_version`).
 */
export function getDataVersion(db: Database.Database): string {
  const fileVersion = db.pragma("data_version", { simple: true }) as number;
  return `${writeEpoch}:${fileVersion}`;
}

/**
 * Detects transient SQLite lock contention errors (`SQLITE_BUSY` / `SQLITE_LOCKED`).
 */
export function isSqliteBusyError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as Error & { code?: string }).code;
  return (
    code === "SQLITE_BUSY" ||
    code === "SQLITE_LOCKED" ||
    error.message.includes("SQLITE_BUSY") ||
    error.message.includes("database is locked")
  );
}

/**
 * Runs an operation with short exponential-backoff retries when SQLite is busy
 * under heavy concurrent multi-user load.
 */
export async function runWithDbRetry<T>(fn: () => T | Promise<T>, maxAttempts = 5): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      attempt += 1;
      if (!isSqliteBusyError(error) || attempt >= maxAttempts) {
        throw error;
      }
      const jitter = Math.floor(Math.random() * 25);
      const delayMs = 20 * 2 ** (attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export function resolveDbPath(overridePath?: string): string {
  if (overridePath) return overridePath;
  const envPath = process.env.MILKFLOW_DB_PATH?.trim();
  if (envPath) {
    return envPath === ":memory:" ? ":memory:" : path.resolve(/*turbopackIgnore: true*/ process.cwd(), envPath);
  }
  return path.join(process.cwd(), "data", "milkflow.db");
}

export function createDatabase(dbPath: string = resolveDbPath()): Database.Database {
  const isMemory = dbPath === ":memory:";
  if (!isMemory) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("temp_store = MEMORY");
  db.pragma("cache_size = -32000");
  db.pragma("wal_autocheckpoint = 1000");
  db.pragma("busy_timeout = 15000");
  db.pragma("foreign_keys = ON");
  if (!isMemory) {
    db.pragma("mmap_size = 67108864");
  }

  db.exec(SQLITE_SCHEMA_SQL);

  // Safe migration for any existing DB created before `deleted_at` was added
  for (const tbl of ["daily_deliveries", "monthly_invoices", "returns", "damages", "expenses"]) {
    const cols = db.prepare(`PRAGMA table_info(${tbl})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === "deleted_at")) {
      db.exec(`ALTER TABLE ${tbl} ADD COLUMN deleted_at TEXT`);
    }
  }

  seedDatabase(db);
  return db;
}

export function getDb(overridePath?: string): Database.Database {
  const targetPath = resolveDbPath(overridePath);
  if (cachedDb && cachedPath === targetPath) {
    return cachedDb;
  }
  if (cachedDb) {
    cachedDb.close();
  }
  cachedDb = createDatabase(targetPath);
  cachedPath = targetPath;
  bumpDataVersion();
  return cachedDb;
}

export function resetCachedDb(): void {
  if (cachedDb) {
    cachedDb.close();
    cachedDb = null;
    cachedPath = null;
  }
  bumpDataVersion();
}
