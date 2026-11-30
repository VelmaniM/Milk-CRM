import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyPassword } from "@/lib/auth/password";
import { loadActorById, SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl } from "@/lib/http/traffic-control";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "auth");
    const body = loginSchema.parse(await req.json());
    const db = getDb();

    const user = db
      .prepare(
        `SELECT id, password_hash, is_active, deleted_at
         FROM users
         WHERE lower(email) = lower(?)`
      )
      .get(body.email.trim()) as
      | { id: string; password_hash: string; is_active: number; deleted_at: string | null }
      | undefined;

    if (!user || !user.is_active || user.deleted_at || !verifyPassword(body.password, user.password_hash)) {
      return NextResponse.json(
        { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } },
        { status: 401 }
      );
    }

    const actor = loadActorById(db, user.id);
    if (!actor) {
      return NextResponse.json(
        { error: { code: "ROLE_INACTIVE", message: "User role is inactive" } },
        { status: 403 }
      );
    }

    const token = signSessionToken(actor.id);
    const res = NextResponse.json({ token, user: actor });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
