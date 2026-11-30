import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl } from "@/lib/http/traffic-control";
import { getHealthPayload } from "@/lib/services/crm-queries";

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    const health = await cachedRead(db, "health", () => getHealthPayload(db));
    return NextResponse.json(health, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}
