import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { approveReturn } from "@/lib/services/returns-damages";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "returns.approve");
    const { id } = await context.params;
    const returnRecord = await runSerializedWrite(() => approveReturn(db, actor, id));
    return NextResponse.json({ returnRecord });
  } catch (error) {
    return handleApiError(error);
  }
}
