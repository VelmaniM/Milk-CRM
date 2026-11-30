import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listDamages } from "@/lib/services/crm-queries";
import { approveDamage, recordDamage } from "@/lib/services/returns-damages";

const damageSchema = z.object({
  damageDate: z.string(),
  routeId: z.string().optional(),
  productId: z.string().min(1),
  batchRef: z.string().optional(),
  quantity: z.union([z.string(), z.number()]),
  reason: z.string().min(1),
  autoApprove: z.boolean().optional(),
  allowNegativeStock: z.boolean().optional(),
  negativeOverrideReason: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");
    const from = req.nextUrl.searchParams.get("from");
    const to = req.nextUrl.searchParams.get("to");

    const damages = await cachedRead(db, `damages:${from ?? ""}:${to ?? ""}`, () =>
      listDamages(db, from, to)
    );
    return NextResponse.json({ damages });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "deliveries.write");
    const body = damageSchema.parse(await req.json());
    if (body.autoApprove && !actor.permissions.includes("damages.approve")) {
      throw new Error(`Role ${actor.roleCode} lacks damages.approve permission`);
    }

    const damage = await runSerializedWrite(() =>
      db.transaction(() => {
        const created = recordDamage(db, actor, body);
        if (body.autoApprove) {
          return approveDamage(db, actor, created.id, {
            allowNegativeStock: body.allowNegativeStock,
            negativeOverrideReason: body.negativeOverrideReason,
          });
        }
        return created;
      })()
    );

    return NextResponse.json({ damage }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
