"use client";

import React, { useState } from "react";
import { CalendarDays } from "lucide-react";
import { fmtMoney, fmtQty, type ProductRow, type TimelineReport } from "./types";

interface Props {
  products: ProductRow[];
  selectedProductId: string;
  onSelectProductId: (id: string) => void;
  timeline: TimelineReport | null;
  onDrillDownDate: (dateStr: string) => void;
}

export function TimelineTab({
  products,
  selectedProductId,
  onSelectProductId,
  timeline,
  onDrillDownDate,
}: Props) {
  const [onlyActiveDays, setOnlyActiveDays] = useState(false);

  const visibleDays = (timeline?.days ?? []).filter((d) => !onlyActiveDays || d.hasActivity);

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">
              Product (Dropdown)
            </label>
            <select
              value={selectedProductId}
              onChange={(e) => onSelectProductId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
            >
              <option value="">All Products (P001–P009)</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={onlyActiveDays}
              onChange={(e) => setOnlyActiveDays(e.target.checked)}
            />
            Hide Zero-Activity Days
          </label>
        </div>

        {timeline && (
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <CalendarDays className="h-4 w-4 text-emerald-600" />
            <span>
              <span className="font-mono font-semibold">{timeline.period.fromDate}</span> →{" "}
              <span className="font-mono font-semibold">{timeline.period.toDate}</span>
            </span>
          </div>
        )}
      </div>

      {/* Start-to-End Summary Cards */}
      {timeline && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
            <p className="text-[11px] font-medium text-slate-500">Opening Stock (Start)</p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">
              {fmtQty(timeline.openingInHandQty)}
            </p>
            <p className="text-[11px] text-slate-500">Carried before {timeline.period.fromDate}</p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-white p-3.5 shadow-sm">
            <p className="text-[11px] font-medium text-slate-500">Total Purchase (IN)</p>
            <p className="mt-1 font-mono text-lg font-bold text-emerald-700">
              {fmtQty(timeline.totals.purchaseQty)}
            </p>
            <p className="font-mono text-[11px] text-slate-500">
              {fmtMoney(timeline.totals.purchaseAmount)}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
            <p className="text-[11px] font-medium text-slate-500">Sales + Distribution</p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">
              {fmtMoney(timeline.totals.salesAmount)}
            </p>
            <p className="font-mono text-[11px] text-slate-500">
              Sales {fmtQty(timeline.totals.salesQty)} • Del {fmtQty(timeline.totals.deliveredQty)}
            </p>
          </div>
          <div className="rounded-2xl border border-sky-200 bg-white p-3.5 shadow-sm">
            <p className="text-[11px] font-medium text-slate-500">Cash / GPay / Credit</p>
            <p className="mt-1 font-mono text-xs font-bold text-emerald-700">
              Cash {fmtMoney(timeline.totals.cashAmount)}
            </p>
            <p className="font-mono text-[11px] text-sky-700">
              GPay {fmtMoney(timeline.totals.gpayAmount)} • Cr {fmtMoney(timeline.totals.notReceivedAmount)}
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-3.5 shadow-sm">
            <p className="text-[11px] font-medium text-emerald-900">Closing In Hand (End)</p>
            <p className="mt-1 font-mono text-lg font-bold text-emerald-800">
              {fmtQty(timeline.closingInHandQty)}
            </p>
            <p className="text-[11px] text-emerald-700">
              Dmg {fmtQty(timeline.totals.damageQty)} • Ret +{fmtQty(timeline.totals.returnRestockQty)}
            </p>
          </div>
        </div>
      )}

      {/* Day-by-Day Running Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            Day-by-Day Running Ledger (Click Any Date Row to Inspect That Day)
          </h2>
          <span className="text-[11px] text-slate-500">
            Showing {visibleDays.length} day(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-2">Date</th>
                <th className="py-2 pr-2 text-right">Opening</th>
                <th className="py-2 pr-2 text-right">+Purchase</th>
                <th className="py-2 pr-2 text-right">-Sales</th>
                <th className="py-2 pr-2 text-right">-Delivery</th>
                <th className="py-2 pr-2 text-right">Not Del</th>
                <th className="py-2 pr-2 text-right">Dmg / Ret</th>
                <th className="py-2 pr-2 text-right">Closing In Hand</th>
                <th className="py-2 pr-2 text-right">Cash ₹</th>
                <th className="py-2 pr-2 text-right">GPay ₹</th>
                <th className="py-2 pr-2 text-right">Credit ₹</th>
                <th className="py-2 text-right">Cash Status</th>
              </tr>
            </thead>
            <tbody>
              {visibleDays.map((day) => (
                <tr
                  key={day.date}
                  onClick={() => onDrillDownDate(day.date)}
                  className={`cursor-pointer border-b border-slate-100 transition hover:bg-emerald-50/60 ${
                    day.hasActivity ? "bg-white font-medium" : "bg-slate-50/40 text-slate-400"
                  }`}
                >
                  <td className="py-2 pr-2 font-mono text-emerald-700 underline decoration-dotted">
                    {day.date}
                  </td>
                  <td className="py-2 pr-2 text-right font-mono">{fmtQty(day.openingInHandQty)}</td>
                  <td className="py-2 pr-2 text-right font-mono text-emerald-700">
                    {fmtQty(day.purchaseQty)}
                  </td>
                  <td className="py-2 pr-2 text-right font-mono">{fmtQty(day.salesQty)}</td>
                  <td className="py-2 pr-2 text-right font-mono">{fmtQty(day.deliveredQty)}</td>
                  <td className="py-2 pr-2 text-right font-mono text-amber-700">
                    {fmtQty(day.notDeliveredQty)}
                  </td>
                  <td className="py-2 pr-2 text-right font-mono">
                    <span className="text-rose-600">{fmtQty(day.damageQty)}</span> /{" "}
                    <span className="text-emerald-600">{fmtQty(day.returnRestockQty)}</span>
                  </td>
                  <td className="py-2 pr-2 text-right font-mono font-bold text-slate-900">
                    {fmtQty(day.closingInHandQty)}
                  </td>
                  <td className="py-2 pr-2 text-right font-mono text-emerald-700">
                    {fmtMoney(day.cashAmount)}
                  </td>
                  <td className="py-2 pr-2 text-right font-mono text-sky-700">
                    {fmtMoney(day.gpayAmount)}
                  </td>
                  <td className="py-2 pr-2 text-right font-mono text-amber-700">
                    {fmtMoney(day.notReceivedAmount)}
                  </td>
                  <td className="py-2 text-right font-mono text-[10px]">
                    {day.cashClosingStatus}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

