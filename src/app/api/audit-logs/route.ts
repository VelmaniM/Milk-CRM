import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl } from "@/lib/http/traffic-control";
import { listAuditLogs } from "@/lib/services/crm-queries";

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "audit.read");
    const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? "100");
    const limit = Number.isFinite(limitParam) ? Math.min(500, Math.max(1, limitParam)) : 100;

    const logs = await cachedRead(db, `audit:${limit}`, () => listAuditLogs(db, limit));
    return NextResponse.json({ logs });
  } catch (error) {
    return handleApiError(error);
  }
}
