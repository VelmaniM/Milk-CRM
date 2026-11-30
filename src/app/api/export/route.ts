import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstToday } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runWithExportGate } from "@/lib/http/traffic-control";
import {
  buildBackupExcelBuffer,
  buildExportFileName,
  EXPORT_SHEETS,
  type ExportSheetId,
  getBackupPreviewStats,
} from "@/lib/services/export-backup";

function default30DayRange(today: string): { from: string; to: string } {
  const [y, m, d] = today.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, d - 29)).toISOString().slice(0, 10);
  return { from: start, to: today };
}

export async function GET(req: NextRequest) {
  try {
    const isPreview = req.nextUrl.searchParams.get("preview") === "1";
    enforceTrafficControl(req, isPreview ? "read" : "export");

    const db = getDb();
    const actor = requireAuth(req, db, "reports.read");

    const today = getIstToday();
    const def = default30DayRange(today);
    const from = req.nextUrl.searchParams.get("from") ?? def.from;
    const to = req.nextUrl.searchParams.get("to") ?? def.to;

    if (isPreview) {
      const stats = await cachedRead(db, `export-preview:${from}:${to}`, () =>
        getBackupPreviewStats(db, from, to)
      );
      return NextResponse.json({ preview: stats });
    }

    const customName = req.nextUrl.searchParams.get("filename") ?? undefined;
    const sheetsParam = req.nextUrl.searchParams.get("sheets");
    const validIds = new Set<string>(EXPORT_SHEETS.map((s) => s.id));
    const selectedSheets = sheetsParam
      ? (sheetsParam
          .split(",")
          .map((s) => s.trim())
          .filter((s) => validIds.has(s)) as ExportSheetId[])
      : undefined;

    const fileName = buildExportFileName(from, to, customName);
    const buffer = await runWithExportGate(() =>
      buildBackupExcelBuffer(db, {
        fromDate: from,
        toDate: to,
        actorName: actor.fullName,
        sheets: selectedSheets,
      })
    );

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
