import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listDeliveries } from "@/lib/services/crm-queries";
import { recordDailyDelivery } from "@/lib/services/delivery-billing";

const deliverySchema = z.object({
  deliveryDate: z.string(),
  routeId: z.string().min(1),
  customerId: z.string().min(1),
  allowNegativeStock: z.boolean().optional(),
  negativeOverrideReason: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        plannedQty: z.union([z.string(), z.number()]),
        deliveredQty: z.union([z.string(), z.number()]),
        notDeliveredQty: z.union([z.string(), z.number()]).optional(),
        notDeliveredReason: z.string().optional(),
      })
    )
    .min(1),
});

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");
    const from = req.nextUrl.searchParams.get("from");
    const to = req.nextUrl.searchParams.get("to");

    const deliveries = await cachedRead(db, `deliveries:${from ?? ""}:${to ?? ""}`, () =>
      listDeliveries(db, from, to)
    );
    return NextResponse.json({ deliveries });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "deliveries.write");
    const body = deliverySchema.parse(await req.json());
    const delivery = await runSerializedWrite(() => recordDailyDelivery(db, actor, body));
    return NextResponse.json({ delivery }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
