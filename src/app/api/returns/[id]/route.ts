import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { cancelReturn } from "@/lib/services/returns-damages";

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "returns.approve");
    const { id } = await context.params;
    const res = await runSerializedWrite(() => cancelReturn(db, actor, id));
    return NextResponse.json(res);
  } catch (error) {
    return handleApiError(error);
  }
}
