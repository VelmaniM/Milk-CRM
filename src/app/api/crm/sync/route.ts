import { NextRequest, NextResponse } from "next/server";
import {
  extractBearerOrCookieToken,
  loadActorById,
  verifySessionToken,
} from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstToday } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl } from "@/lib/http/traffic-control";
import { getCrmSyncSnapshot, getHealthPayload } from "@/lib/services/crm-queries";

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();

    const token = extractBearerOrCookieToken(req);
    const payload = token ? verifySessionToken(token) : null;
    const actor = payload ? loadActorById(db, payload.sub) : null;

    if (!actor) {
      const health = await cachedRead(db, "health", () => getHealthPayload(db));
      return NextResponse.json(
        { authenticated: false, health, user: null },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const today = getIstToday();
    const from = req.nextUrl.searchParams.get("from") || `${today.slice(0, 7)}-01`;
    const to = req.nextUrl.searchParams.get("to") || today;
    const date = req.nextUrl.searchParams.get("date") || to;
    const productId = req.nextUrl.searchParams.get("productId") || "";

    const cacheKey = `sync:${actor.roleCode}:${from}:${to}:${date}:${productId}`;
    const snapshot = await cachedRead(db, cacheKey, () =>
      getCrmSyncSnapshot(db, actor, { from, to, date, productId })
    );

    return NextResponse.json(
      { authenticated: true, ...snapshot, user: actor },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
