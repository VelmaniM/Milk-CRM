import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstToday } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl } from "@/lib/http/traffic-control";
import { getDailyCashSummary } from "@/lib/services/cash-reports";

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "dashboard.read");
    const date = req.nextUrl.searchParams.get("date") ?? getIstToday();
    const cash = await cachedRead(db, `cash:${date}`, () => getDailyCashSummary(db, date));
    return NextResponse.json({ cash });
  } catch (error) {
    return handleApiError(error);
  }
}
