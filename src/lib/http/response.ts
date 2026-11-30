import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ApiError } from "@/lib/auth/session";
import { isSqliteBusyError } from "@/lib/db/sqlite";

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    const headers = error.status === 429 ? { "Retry-After": "5" } : undefined;
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: error.status, headers }
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request payload",
          issues: error.issues,
        },
      },
      { status: 400 }
    );
  }

  if (isSqliteBusyError(error)) {
    return NextResponse.json(
      {
        error: {
          code: "SERVICE_BUSY",
          message: "Server is busy handling concurrent requests. Please retry in a moment.",
        },
      },
      { status: 503, headers: { "Retry-After": "1" } }
    );
  }

  const msg = error instanceof Error ? error.message : "Unexpected internal error";
  const isConflict =
    msg.includes("UNIQUE constraint") ||
    msg.includes("Duplicate") ||
    msg.includes("already locked") ||
    msg.includes("immutable");

  const isBadInput =
    msg.includes("not found") ||
    msg.includes("Negative stock") ||
    msg.includes("Cannot") ||
    msg.includes("must be") ||
    msg.includes("Invalid");

  return NextResponse.json(
    {
      error: {
        code: isConflict ? "CONFLICT" : isBadInput ? "BUSINESS_RULE_VIOLATION" : "INTERNAL_ERROR",
        message: msg,
      },
    },
    { status: isConflict ? 409 : isBadInput ? 400 : 500 }
  );
}
