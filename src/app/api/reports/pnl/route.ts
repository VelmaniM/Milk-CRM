import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstToday } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl } from "@/lib/http/traffic-control";
import { getProfitAndLoss } from "@/lib/services/cash-reports";

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "reports.read");
    const today = getIstToday();
    const from = req.nextUrl.searchParams.get("from") ?? `${today.slice(0, 7)}-01`;
    const to = req.nextUrl.searchParams.get("to") ?? today;
    const pnl = await cachedRead(db, `pnl:${from}:${to}`, () => getProfitAndLoss(db, from, to));
    return NextResponse.json({ pnl });
  } catch (error) {
    return handleApiError(error);
  }
}
