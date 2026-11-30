import crypto from "node:crypto";
import type Database from "better-sqlite3";
import type { NextRequest } from "next/server";

export interface AuthActor {
  id: string;
  email: string;
  fullName: string;
  roleCode: string;
  roleName: string;
  permissions: string[];
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const SESSION_COOKIE_NAME = "milkflow_session";

function getSecret(): string {
  return process.env.MILKFLOW_AUTH_SECRET?.trim() || "local-dev-milkflow-secret-change-in-prod";
}

interface TokenPayload {
  sub: string;
  exp: number;
}

export function signSessionToken(userId: string, ttlSeconds: number = 60 * 60 * 24 * 7): string {
  const payload: TokenPayload = {
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  const expectedSig = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TokenPayload;
    if (!parsed.sub || typeof parsed.exp !== "number") return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function loadActorById(db: Database.Database, userId: string): AuthActor | null {
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.full_name, r.code as role_code, r.name as role_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = ? AND u.is_active = 1 AND u.deleted_at IS NULL
         AND r.is_active = 1 AND r.deleted_at IS NULL`
    )
    .get(userId) as
    | { id: string; email: string; full_name: string; role_code: string; role_name: string }
    | undefined;

  if (!row) return null;

  const perms = db
    .prepare(
      `SELECT p.key
       FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
       JOIN roles r ON r.id = rp.role_id
       WHERE r.code = ?`
    )
    .all(row.role_code) as Array<{ key: string }>;

  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    roleCode: row.role_code,
    roleName: row.role_name,
    permissions: perms.map((p) => p.key),
  };
}

export function extractBearerOrCookieToken(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return cookieToken?.trim() || null;
}

export function requireAuth(
  req: NextRequest,
  db: Database.Database,
  requiredPermission?: string
): AuthActor {
  const token = extractBearerOrCookieToken(req);
  if (!token) {
    throw new ApiError(401, "UNAUTHORIZED", "Authentication token required (Bearer token or session cookie)");
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    throw new ApiError(401, "INVALID_TOKEN", "Invalid or expired session token");
  }

  const actor = loadActorById(db, payload.sub);
  if (!actor) {
    throw new ApiError(401, "USER_INACTIVE", "User not found or inactive");
  }

  if (requiredPermission && !actor.permissions.includes(requiredPermission)) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      `Role ${actor.roleCode} lacks permission "${requiredPermission}"`
    );
  }

  return actor;
}

