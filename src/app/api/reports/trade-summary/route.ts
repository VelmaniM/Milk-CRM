import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstToday } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl } from "@/lib/http/traffic-control";
import { getTradeSummary } from "@/lib/services/cash-reports";

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "dashboard.read");
    const today = getIstToday();
    const from = req.nextUrl.searchParams.get("from") ?? `${today.slice(0, 7)}-01`;
    const to = req.nextUrl.searchParams.get("to") ?? today;
    const productId = req.nextUrl.searchParams.get("productId") || undefined;

    const summary = await cachedRead(
      db,
      `trade-summary:${from}:${to}:${productId ?? ""}`,
      () => getTradeSummary(db, from, to, productId)
    );
    return NextResponse.json({ summary });
  } catch (error) {
    return handleApiError(error);
  }
}
