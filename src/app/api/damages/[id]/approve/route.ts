import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { approveDamage } from "@/lib/services/returns-damages";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "damages.approve");
    const { id } = await context.params;

    let body: { allowNegativeStock?: boolean; negativeOverrideReason?: string } = {};
    try {
      body = (await req.json()) as typeof body;
    } catch {
      body = {};
    }

    const damage = await runSerializedWrite(() => approveDamage(db, actor, id, body));
    return NextResponse.json({ damage });
  } catch (error) {
    return handleApiError(error);
  }
}

