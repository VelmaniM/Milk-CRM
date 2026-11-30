import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl } from "@/lib/http/traffic-control";
import { listStock } from "@/lib/services/crm-queries";

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");

    const from = req.nextUrl.searchParams.get("from");
    const to = req.nextUrl.searchParams.get("to");
    const period = from && to ? { fromDate: from, toDate: to } : undefined;

    const stock = await cachedRead(db, `stock:${from ?? ""}:${to ?? ""}`, () =>
      listStock(db, period)
    );
    return NextResponse.json({ stock });
  } catch (error) {
    return handleApiError(error);
  }
}
