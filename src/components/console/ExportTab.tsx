"use client";

import React, { useMemo, useRef, useState } from "react";
import { Calendar, Download, FileSpreadsheet } from "lucide-react";
import { ClickOpenModal } from "./ClickOpenPanel";

interface ExportTabProps {
  today: string;
  token: string;
  onNotify: (kind: "success" | "error", msg: string) => void;
}

interface SaveFilePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    startIn?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<{
    name: string;
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

type PresetId = "TODAY" | "10D" | "30D" | "90D" | "THIS_MONTH" | "LAST_MONTH" | "CUSTOM";

function shiftUtcDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

function getMonthBounds(dateStr: string, monthOffset: number): { from: string; to: string } {
  const [y, m] = dateStr.split("-").map(Number);
  const startDt = new Date(Date.UTC(y, m - 1 + monthOffset, 1));
  const endDt = new Date(Date.UTC(startDt.getUTCFullYear(), startDt.getUTCMonth() + 1, 0));
  return {
    from: startDt.toISOString().slice(0, 10),
    to: endDt.toISOString().slice(0, 10),
  };
}

function defaultFileBase(from: string, to: string, preset: PresetId): string {
  if (from === to) return `MilkFlow_Backup_${from}`;
  if (preset === "10D") return `MilkFlow_Backup_10Days_${from}_to_${to}`;
  if (preset === "30D") return `MilkFlow_Backup_30Days_${from}_to_${to}`;
  if (preset === "90D") return `MilkFlow_Backup_90Days_${from}_to_${to}`;
  if (preset === "THIS_MONTH" || preset === "LAST_MONTH") {
    const [y, m] = from.split("-").map(Number);
    const label = new Date(Date.UTC(y, m - 1, 1))
      .toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
      .replace(/\s+/g, "_");
    return `MilkFlow_Backup_${label}`;
  }
  return `MilkFlow_Backup_${from}_to_${to}`;
}

export function ExportTab({ today, token, onNotify }: ExportTabProps) {
  const initialFrom = useMemo(() => shiftUtcDays(today, -29), [today]);

  const [preset, setPreset] = useState<PresetId>("30D");
  const [fromDate, setFromDate] = useState(initialFrom);
  const [toDate, setToDate] = useState(today);
  const [customName, setCustomName] = useState(() => defaultFileBase(initialFrom, today, "30D"));
  const [nameEdited, setNameEdited] = useState(false);

  const [downloading, setDownloading] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [modalFileName, setModalFileName] = useState("");
  const modalInputRef = useRef<HTMLInputElement | null>(null);

  const dayCount = useMemo(() => {
    if (!fromDate || !toDate || toDate < fromDate) return 0;
    const [fy, fm, fd] = fromDate.split("-").map(Number);
    const [ty, tm, td] = toDate.split("-").map(Number);
    return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1;
  }, [fromDate, toDate]);

  function applyPreset(nextPreset: PresetId) {
    setPreset(nextPreset);
    let nextFrom = today;
    let nextTo = today;
    if (nextPreset === "TODAY") {
      nextFrom = today;
      nextTo = today;
    } else if (nextPreset === "10D") {
      nextFrom = shiftUtcDays(today, -9);
      nextTo = today;
    } else if (nextPreset === "30D") {
      nextFrom = shiftUtcDays(today, -29);
      nextTo = today;
    } else if (nextPreset === "90D") {
      nextFrom = shiftUtcDays(today, -89);
      nextTo = today;
    } else if (nextPreset === "THIS_MONTH") {
      nextFrom = getMonthBounds(today, 0).from;
      nextTo = today;
    } else if (nextPreset === "LAST_MONTH") {
      const b = getMonthBounds(today, -1);
      nextFrom = b.from;
      nextTo = b.to;
    }
    setFromDate(nextFrom);
    setToDate(nextTo);
    if (!nameEdited) {
      setCustomName(defaultFileBase(nextFrom, nextTo, nextPreset));
    }
  }

  function handleCustomDateChange(field: "from" | "to", value: string) {
    setPreset("CUSTOM");
    const nextFrom = field === "from" ? value : fromDate;
    const nextTo = field === "to" ? value : toDate;
    if (field === "from") setFromDate(value);
    else setToDate(value);

    if (!nameEdited && nextFrom && nextTo && nextTo >= nextFrom) {
      setCustomName(defaultFileBase(nextFrom, nextTo, "CUSTOM"));
    }
  }

  function validateRange(): boolean {
    if (!fromDate || !toDate) {
      onNotify("error", "Please select From and To dates");
      return false;
    }
    if (toDate < fromDate) {
      onNotify("error", "To Date cannot be earlier than From Date");
      return false;
    }
    if (dayCount > 366) {
      onNotify("error", "Date range cannot exceed 366 days");
      return false;
    }
    return true;
  }

  function sanitizeBaseName(raw: string): string {
    const cleaned = raw
      .trim()
      .replace(/\.xlsx$/i, "")
      .replace(/[\\/:*?"<>|]/g, "")
      .replace(/\s+/g, "_");
    return cleaned || defaultFileBase(fromDate, toDate, preset);
  }

  async function fetchExcelBlob(baseName: string): Promise<{ blob: Blob; downloadName: string }> {
    const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
    const params = new URLSearchParams({
      from: fromDate,
      to: toDate,
      filename: baseName,
    });

    const res = await fetch(`/api/export?${params.toString()}`, { headers });
    if (!res.ok) {
      let msg = "Failed to export Excel backup";
      try {
        const errJson = await res.json();
        msg = errJson?.error?.message ?? msg;
      } catch {
        // ignore parse error
      }
      throw new Error(msg);
    }

    const blob = await res.blob();
    const disposition = res.headers.get("Content-Disposition") ?? "";
    const match = /filename="([^"]+)"/i.exec(disposition);
    return { blob, downloadName: match?.[1] ?? `${baseName}.xlsx` };
  }

  function triggerBrowserDownload(blob: Blob, downloadName: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = downloadName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleExportSave() {
    if (!validateRange()) return;

    const baseName = sanitizeBaseName(customName);
    const suggestedName = `${baseName}.xlsx`;

    const win = typeof window !== "undefined" ? (window as SaveFilePickerWindow) : null;
    if (win && typeof win.showSaveFilePicker === "function" && window.isSecureContext) {
      try {
        const fileHandle = await win.showSaveFilePicker({
          suggestedName,
          startIn: "downloads",
          types: [
            {
              description: "Excel Workbook (.xlsx)",
              accept: {
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
              },
            },
          ],
        });

        setDownloading(true);
        const { blob } = await fetchExcelBlob(baseName);
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();

        const finalName = fileHandle.name || suggestedName;
        setCustomName(finalName.replace(/\.xlsx$/i, ""));
        setNameEdited(true);
        onNotify("success", `Saved "${finalName}" (${dayCount} days)`);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
      } finally {
        setDownloading(false);
      }
    }

    setModalFileName(baseName);
    setSaveModalOpen(true);
    setTimeout(() => {
      modalInputRef.current?.focus();
      modalInputRef.current?.select();
    }, 30);
  }

  async function confirmModalSave(e: React.FormEvent) {
    e.preventDefault();
    if (!validateRange()) return;

    const baseName = sanitizeBaseName(modalFileName);
    setCustomName(baseName);
    setNameEdited(true);
    setDownloading(true);
    try {
      const { blob, downloadName } = await fetchExcelBlob(baseName);
      triggerBrowserDownload(blob, downloadName);
      setSaveModalOpen(false);
      onNotify("success", `Saved "${downloadName}" (${dayCount} days)`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Export failed");
    } finally {
      setDownloading(false);
    }
  }

  const presets: Array<{ id: PresetId; label: string }> = [
    { id: "10D", label: "10 Days" },
    { id: "30D", label: "30 Days" },
    { id: "90D", label: "90 Days" },
    { id: "THIS_MONTH", label: "This Month" },
    { id: "LAST_MONTH", label: "Last Month" },
    { id: "TODAY", label: "Today" },
  ];

  return (
    <div className="mx-auto max-w-2xl">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-5">
        {/* Quick Range Pills */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">Select Range</span>
            {dayCount > 0 && (
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                  dayCount > 366
                    ? "bg-rose-50 text-rose-700"
                    : "bg-emerald-50 text-emerald-700"
                }`}
              >
                {dayCount} {dayCount === 1 ? "Day" : "Days"}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {presets.map((p) => {
              const active = preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/50"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Date Pickers */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-700">
            <span className="mb-1 flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              From Date
            </span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => handleCustomDateChange("from", e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </label>

          <label className="text-xs font-medium text-slate-700">
            <span className="mb-1 flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              To Date
            </span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => handleCustomDateChange("to", e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </label>
        </div>

        {/* File Name + Export Button */}
        <div className="space-y-3 border-t border-slate-100 pt-4">
          <label className="block text-xs font-medium text-slate-700">
            <span className="mb-1 flex items-center gap-1">
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              File Name
            </span>
            <div className="flex items-center overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-emerald-600">
              <input
                type="text"
                value={customName}
                onChange={(e) => {
                  setNameEdited(true);
                  setCustomName(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleExportSave();
                  }
                }}
                placeholder="Enter file name..."
                className="min-w-0 flex-1 px-3 py-2 font-mono text-xs text-slate-900 focus:outline-none"
              />
              <span className="border-l border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold text-slate-500">
                .xlsx
              </span>
            </div>
          </label>

          <button
            type="button"
            disabled={downloading || dayCount <= 0 || dayCount > 366}
            onClick={() => void handleExportSave()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {downloading ? "Exporting..." : "Export (.xlsx)"}
          </button>
        </div>
      </div>

      {/* Fallback Save As Modal */}
      <ClickOpenModal
        open={saveModalOpen}
        title="Save Excel File"
        onClose={() => !downloading && setSaveModalOpen(false)}
      >
        <form onSubmit={(e) => void confirmModalSave(e)} className="space-y-4">
          <label className="block text-xs font-medium text-slate-700">
            File Name
            <div className="mt-1.5 flex items-center overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-emerald-600">
              <input
                ref={modalInputRef}
                type="text"
                value={modalFileName}
                onChange={(e) => setModalFileName(e.target.value)}
                placeholder="Enter file name..."
                required
                className="min-w-0 flex-1 px-3 py-2 font-mono text-xs text-slate-900 focus:outline-none"
              />
              <span className="border-l border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold text-slate-500">
                .xlsx
              </span>
            </div>
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={downloading}
              onClick={() => setSaveModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={downloading || !modalFileName.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading ? "Saving..." : "Save"}
            </button>
          </div>
        </form>
      </ClickOpenModal>
    </div>
  );
}
