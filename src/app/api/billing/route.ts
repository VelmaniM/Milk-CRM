import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl } from "@/lib/http/traffic-control";
import { listInvoices } from "@/lib/services/crm-queries";

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");
    const invoices = await cachedRead(db, "billing", () => listInvoices(db));
    return NextResponse.json({ invoices });
  } catch (error) {
    return handleApiError(error);
  }
}
