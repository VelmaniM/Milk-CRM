import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const actor = requireAuth(req, db);
    return NextResponse.json({ user: actor });
  } catch (error) {
    return handleApiError(error);
  }
}

