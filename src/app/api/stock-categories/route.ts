import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl } from "@/lib/http/traffic-control";
import { listStockCategories } from "@/lib/services/crm-queries";

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");

    const from = req.nextUrl.searchParams.get("from");
    const to = req.nextUrl.searchParams.get("to");
    const productId = req.nextUrl.searchParams.get("productId");

    const result = await cachedRead(
      db,
      `stock-cats:${from ?? ""}:${to ?? ""}:${productId ?? ""}`,
      () => listStockCategories(db, { from, to, productId })
    );
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
