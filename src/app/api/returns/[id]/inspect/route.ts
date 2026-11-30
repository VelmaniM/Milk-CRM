import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { inspectReturn } from "@/lib/services/returns-damages";

const schema = z.object({
  inspectionNotes: z.string().min(1),
  approvedForRestock: z.boolean(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "returns.inspect");
    const { id } = await context.params;
    const body = schema.parse(await req.json());
    const returnRecord = await runSerializedWrite(() => inspectReturn(db, actor, id, body));
    return NextResponse.json({ returnRecord });
  } catch (error) {
    return handleApiError(error);
  }
}
