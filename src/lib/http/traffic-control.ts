import crypto from "node:crypto";
import type Database from "better-sqlite3";
import type { NextRequest } from "next/server";
import { ApiError, extractBearerOrCookieToken } from "@/lib/auth/session";
import { bumpDataVersion, getDataVersion, runWithDbRetry } from "@/lib/db/sqlite";

export type TrafficBucket = "read" | "write" | "auth" | "export";

interface BucketRule {
  limit: number;
  windowMs: number;
}

const BUCKET_RULES: Record<TrafficBucket, BucketRule> = {
  read: { limit: 1200, windowMs: 60_000 },
  write: { limit: 300, windowMs: 60_000 },
  auth: { limit: 60, windowMs: 60_000 },
  export: { limit: 20, windowMs: 60_000 },
};

const MAX_CACHE_ENTRIES = 250;
const CACHE_TTL_MS = 30_000;
const MAX_CONCURRENT_EXPORTS = 3;

interface RateEntry {
  count: number;
  resetAt: number;
}

interface CacheEntry {
  version: string;
  expiresAt: number;
  value: unknown;
}

const rateBuckets = new Map<string, RateEntry>();
const readCache = new Map<string, CacheEntry>();
const inFlightReads = new Map<string, Promise<unknown>>();

let writeTail: Promise<void> = Promise.resolve();
let activeExports = 0;
const exportWaiters: Array<() => void> = [];

function resolveClientKey(req: NextRequest): string {
  const token = extractBearerOrCookieToken(req);
  if (token) {
    return `tok:${crypto.createHash("sha256").update(token).digest("hex").slice(0, 16)}`;
  }
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  return `ip:${forwarded || realIp || "local"}`;
}

/**
 * Enforces per-client sliding-window rate limits per endpoint class so
 * concurrent multi-user traffic stays fast without runaway bursts.
 */
export function enforceTrafficControl(req: NextRequest, bucket: TrafficBucket = "read"): void {
  const rule = BUCKET_RULES[bucket];
  const now = Date.now();
  const key = `${bucket}:${resolveClientKey(req)}`;

  if (rateBuckets.size > 2000) {
    for (const [k, entry] of rateBuckets) {
      if (entry.resetAt <= now) rateBuckets.delete(k);
    }
  }

  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + rule.windowMs });
    return;
  }

  if (existing.count >= rule.limit) {
    const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    throw new ApiError(
      429,
      "RATE_LIMITED",
      `Too many requests. Please retry in ${retrySec}s.`
    );
  }

  existing.count += 1;
}

/**
 * Versioned singleflight read cache:
 * - Returns cached payload immediately while DB `dataVersion` is unchanged.
 * - Coalesces concurrent identical reads so only one DB query runs.
 * - Automatically invalidates on every write via `bumpDataVersion()`.
 */
export async function cachedRead<T>(
  db: Database.Database,
  cacheKey: string,
  producer: () => T | Promise<T>
): Promise<T> {
  const version = getDataVersion(db);
  const fullKey = `${version}::${cacheKey}`;
  const now = Date.now();

  const hit = readCache.get(fullKey);
  if (hit && hit.expiresAt > now) {
    return hit.value as T;
  }
  if (hit) {
    readCache.delete(fullKey);
  }

  const pending = inFlightReads.get(fullKey);
  if (pending) {
    return (await pending) as T;
  }

  const work = (async () => {
    const value = await runWithDbRetry(() => producer());
    if (readCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = readCache.keys().next().value;
      if (oldestKey !== undefined) readCache.delete(oldestKey);
    }
    readCache.set(fullKey, {
      version,
      expiresAt: Date.now() + CACHE_TTL_MS,
      value,
    });
    return value;
  })();

  inFlightReads.set(fullKey, work);
  try {
    return (await work) as T;
  } finally {
    inFlightReads.delete(fullKey);
  }
}

/**
 * Serializes write mutations through an async queue + SQLite busy retry,
 * preventing `SQLITE_BUSY` crashes and bumping read cache version on commit.
 */
export async function runSerializedWrite<T>(fn: () => T | Promise<T>): Promise<T> {
  const previous = writeTail;
  let release!: () => void;
  writeTail = new Promise<void>((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    const result = await runWithDbRetry(fn);
    bumpDataVersion();
    return result;
  } finally {
    release();
  }
}

/**
 * Limits heavy Excel export builds concurrently so simultaneous multi-user
 * downloads queue smoothly without memory spikes or crashes.
 */
export async function runWithExportGate<T>(fn: () => Promise<T>): Promise<T> {
  if (activeExports >= MAX_CONCURRENT_EXPORTS) {
    await new Promise<void>((resolve) => exportWaiters.push(resolve));
  }
  activeExports += 1;
  try {
    return await fn();
  } finally {
    activeExports -= 1;
    const next = exportWaiters.shift();
    if (next) next();
  }
}

/**
 * Clears in-memory traffic control state (intended for tests).
 */
export function resetTrafficControl(): void {
  rateBuckets.clear();
  readCache.clear();
  inFlightReads.clear();
}
