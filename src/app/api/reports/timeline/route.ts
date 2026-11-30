import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstToday, getMonthDateRange } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl } from "@/lib/http/traffic-control";
import { getTimelineReport } from "@/lib/services/cash-reports";

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "dashboard.read");

    const today = getIstToday();
    const monthParam = req.nextUrl.searchParams.get("month");
    const dateParam = req.nextUrl.searchParams.get("date");
    const productId = req.nextUrl.searchParams.get("productId") || undefined;

    let fromDate = req.nextUrl.searchParams.get("from");
    let toDate = req.nextUrl.searchParams.get("to");

    if (dateParam) {
      fromDate = dateParam;
      toDate = dateParam;
    } else if (monthParam) {
      const range = getMonthDateRange(monthParam);
      fromDate = range.startDate;
      toDate = range.endDate;
    } else if (!fromDate || !toDate) {
      const range = getMonthDateRange(today.slice(0, 7));
      fromDate = fromDate ?? range.startDate;
      toDate = toDate ?? range.endDate;
    }

    const timeline = await cachedRead(
      db,
      `timeline:${fromDate}:${toDate}:${productId ?? ""}`,
      () => getTimelineReport(db, fromDate!, toDate!, productId)
    );
    return NextResponse.json({ timeline });
  } catch (error) {
    return handleApiError(error);
  }
}
