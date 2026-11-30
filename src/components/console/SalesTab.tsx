"use client";

import React, { useState } from "react";
import { Check, ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { ClickOpenModal } from "./ClickOpenPanel";
import { useManualEntryKeyboard } from "./useManualEntryKeyboard";
import {
  apiRequest,
  fmtMoney,
  fmtQty,
  type SaleRow,
  type SharedTabProps,
  type TradeSummary,
} from "./types";

interface Props extends SharedTabProps {
  sales: SaleRow[];
  tradeSummary: TradeSummary | null;
}

interface SaleDraftItem {
  productId: string;
  quantity: string;
  unitPrice: string;
}

export function SalesTab({
  today,
  user,
  routes,
  products,
  customers,
  sales,
  tradeSummary,
  onNotify,
  onRefresh,
}: Props) {
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [modeFilter, setModeFilter] = useState<"" | "CASH" | "GPAY" | "CREDIT">("");
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null);
  const [openAddSale, setOpenAddSale] = useState(false);
  const [editingSaleId, setEditingSaleId] = useState<string | null>(null);

  const [saleDate, setSaleDate] = useState(today);
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [routeId, setRouteId] = useState("");
  const [paymentMode, setPaymentMode] = useState<"CASH" | "GPAY" | "CREDIT">("CASH");
  const [saleItems, setSaleItems] = useState<SaleDraftItem[]>([
    {
      productId: products[0]?.id ?? "",
      quantity: "10",
      unitPrice: fmtQty(products[0]?.currentRate ?? "26"),
    },
  ]);
  const [allowNeg, setAllowNeg] = useState(false);
  const [negReason, setNegReason] = useState("");
  const [savingSale, setSavingSale] = useState(false);

  const canSale = user.permissions.includes("sales.write");
  const canOverrideNeg = user.permissions.includes("inventory.override_negative");

  // Inline Manual Sheet Entry state
  const [sheetCustomerId, setSheetCustomerId] = useState(customers[0]?.id ?? "");
  const [sheetPaymentMode, setSheetPaymentMode] = useState<"CASH" | "GPAY" | "CREDIT">("CASH");
  const [sheetSaleQtys, setSheetSaleQtys] = useState<Record<string, string>>({});
  const [sheetSalePrices, setSheetSalePrices] = useState<Record<string, string>>({});
  const [sheetAllowNeg, setSheetAllowNeg] = useState(false);
  const [sheetNegReason, setSheetNegReason] = useState("");
  const [savingSheet, setSavingSheet] = useState(false);

  const manualSaleEntries = (tradeSummary?.byProduct ?? [])
    .map((r) => {
      const qty = Number(sheetSaleQtys[r.productId] || 0);
      const prod = products.find((p) => p.id === r.productId);
      const priceRaw = sheetSalePrices[r.productId];
      const unitPrice =
        priceRaw !== undefined && priceRaw !== ""
          ? Number(priceRaw)
          : Number(fmtQty(prod?.currentRate ?? "26"));
      return { productId: r.productId, productCode: r.productCode, qty, unitPrice };
    })
    .filter((x) => x.qty > 0);

  const manualSaleTotal = manualSaleEntries.reduce((acc, x) => acc + x.qty * x.unitPrice, 0);

  async function saveManualSales() {
    if (!manualSaleEntries.length) {
      onNotify("error", "Enter at least one Sell Qty in the table");
      return;
    }
    setSavingSheet(true);
    try {
      const res = await apiRequest<{ sale: { docNumber: string; totalAmount: string } }>(
        "/api/sales",
        {
          method: "POST",
          body: JSON.stringify({
            saleDate: today,
            customerId: sheetCustomerId || undefined,
            paymentMode: sheetPaymentMode,
            allowNegativeStock: canOverrideNeg ? sheetAllowNeg : false,
            negativeOverrideReason: sheetAllowNeg ? sheetNegReason : undefined,
            items: manualSaleEntries.map((x) => ({
              productId: x.productId,
              quantity: String(x.qty),
              unitPrice: String(x.unitPrice),
            })),
          }),
        }
      );
      setSheetSaleQtys({});
      onNotify(
        "success",
        `Sale ${res.sale.docNumber} saved (${sheetPaymentMode} • ${fmtMoney(res.sale.totalAmount)})`
      );
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Manual sales save failed");
    } finally {
      setSavingSheet(false);
    }
  }

  const filteredProductRows = (tradeSummary?.byProduct ?? []).filter(
    (r) => !selectedProductId || r.productId === selectedProductId
  );

  async function applySaleRow(rowIdx: number) {
    const row = filteredProductRows[rowIdx];
    if (!row) return;

    const sellQtyRaw = sheetSaleQtys[row.productId];
    const isExplicitZero =
      sellQtyRaw !== undefined && sellQtyRaw.trim() !== "" && Number(sellQtyRaw) === 0;
    const sellQty = Number(sellQtyRaw || 0);
    const prod = products.find((p) => p.id === row.productId);
    const priceRaw = sheetSalePrices[row.productId];
    const unitPrice =
      priceRaw !== undefined && priceRaw !== ""
        ? Number(priceRaw)
        : Number(fmtQty(prod?.currentRate ?? "26"));

    const hasExistingSale = Number(row.salesQty) > 0;

    const advanceToNextRow = () => {
      setTimeout(() => {
        const root = manualContainerRef.current;
        if (!root) return;
        const nextInput = root.querySelector<HTMLInputElement>(
          `input[data-manual-input="true"][data-row-idx="${rowIdx + 1}"][data-col-idx="0"]`
        );
        if (nextInput) {
          nextInput.focus();
          nextInput.select();
        }
      }, 50);
    };

    if ((sellQtyRaw === undefined || sellQtyRaw.trim() === "") || (isExplicitZero && !hasExistingSale)) {
      setSheetSaleQtys((prev) => {
        const next = { ...prev };
        delete next[row.productId];
        return next;
      });
      advanceToNextRow();
      return;
    }

    setSavingSheet(true);
    try {
      if (sellQty > 0) {
        const res = await apiRequest<{ sale: { docNumber: string; totalAmount: string } }>(
          "/api/sales",
          {
            method: "POST",
            body: JSON.stringify({
              saleDate: today,
              customerId: sheetCustomerId || undefined,
              paymentMode: sheetPaymentMode,
              allowNegativeStock: canOverrideNeg ? sheetAllowNeg : false,
              negativeOverrideReason: sheetAllowNeg ? sheetNegReason : undefined,
              items: [
                {
                  productId: row.productId,
                  quantity: String(sellQty),
                  unitPrice: String(unitPrice),
                },
              ],
            }),
          }
        );

        onNotify(
          "success",
          `${row.productCode}: ${sellQty} sold applied (${fmtMoney(res.sale.totalAmount)})`
        );
      } else if (isExplicitZero && hasExistingSale) {
        // Reset/update sale to 0
        const matchingSale = sales.find(
          (s) =>
            s.sale_date === today &&
            (s.items ?? []).some((it) => it.productId === row.productId)
        );
        if (matchingSale) {
          if ((matchingSale.items ?? []).length <= 1) {
            await apiRequest(`/api/sales/${matchingSale.id}`, { method: "DELETE" });
          } else {
            const updatedItems = (matchingSale.items ?? []).filter(
              (it) => it.productId !== row.productId
            );
            await apiRequest(`/api/sales/${matchingSale.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                saleDate: matchingSale.sale_date,
                customerId: matchingSale.customer_id,
                paymentMode: matchingSale.payment_mode,
                items: updatedItems.map((it) => ({
                  productId: it.productId,
                  quantity: it.quantity,
                  unitPrice: it.unitPrice,
                })),
              }),
            });
          }
          onNotify("success", `${row.productCode}: Sale updated to 0 applied!`);
        }
      }

      // Clear this specific row's draft
      setSheetSaleQtys((prev) => {
        const next = { ...prev };
        delete next[row.productId];
        return next;
      });
      setSheetSalePrices((prev) => {
        const next = { ...prev };
        delete next[row.productId];
        return next;
      });

      await onRefresh();
      advanceToNextRow();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Row sale apply failed");
    } finally {
      setSavingSheet(false);
    }
  }

  const {
    containerRef: manualContainerRef,
    saveButtonRef: manualSaveBtnRef,
    noteInputRef: manualNoteInputRef,
    handleInputKeyDown: handleManualInputKeyDown,
    handleSaveButtonKeyDown: handleManualSaveBtnKeyDown,
    handleNoteKeyDown: handleManualNoteKeyDown,
    handleInputFocus: handleManualInputFocus,
    handleContainerKeyDown: handleManualContainerKeyDown,
  } = useManualEntryKeyboard({
    onApplyRow: applySaleRow,
    onApplyAll: saveManualSales,
    hasEntries: manualSaleEntries.length > 0,
    isSaving: savingSheet,
    onEmpty: () =>
      onNotify("error", "Enter at least one Sell Qty in the table before applying"),
  });

  const filteredSales = sales.filter((s) => {
    const matchMode = !modeFilter || s.payment_mode === modeFilter;
    const matchProd =
      !selectedProductId ||
      (s.items ?? []).some((it) => it.productId === selectedProductId);
    return matchMode && matchProd;
  });

  const displayTotals =
    selectedProductId && filteredProductRows[0]
      ? filteredProductRows[0]
      : tradeSummary?.totals;

  function addSaleRow() {
    const usedIds = new Set(saleItems.map((i) => i.productId));
    const nextProd = products.find((p) => !usedIds.has(p.id)) ?? products[0];
    setSaleItems((prev) => [
      ...prev,
      {
        productId: nextProd?.id ?? "",
        quantity: "5",
        unitPrice: fmtQty(nextProd?.currentRate ?? "26"),
      },
    ]);
  }

  function updateSaleRow(idx: number, patch: Partial<SaleDraftItem>) {
    setSaleItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.productId) {
          const prod = products.find((p) => p.id === patch.productId);
          if (prod && Number(prod.currentRate) > 0) {
            next.unitPrice = fmtQty(prod.currentRate);
          }
        }
        return next;
      })
    );
  }

  function removeSaleRow(idx: number) {
    setSaleItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  }

  const grandTotalNum = saleItems.reduce((sum, item) => {
    const q = Number(item.quantity) || 0;
    const p = Number(item.unitPrice) || 0;
    return sum + q * p;
  }, 0);

  async function submitSale(e: React.FormEvent) {
    e.preventDefault();
    setSavingSale(true);
    try {
      const payload = {
        saleDate,
        customerId: customerId || undefined,
        routeId: routeId || undefined,
        paymentMode,
        allowNegativeStock: allowNeg,
        negativeOverrideReason: allowNeg ? negReason : undefined,
        items: saleItems,
      };
      const res = editingSaleId
        ? await apiRequest<{ sale: { docNumber: string; totalAmount: string } }>(
            `/api/sales/${editingSaleId}`,
            { method: "PATCH", body: JSON.stringify(payload) }
          )
        : await apiRequest<{ sale: { docNumber: string; totalAmount: string } }>("/api/sales", {
            method: "POST",
            body: JSON.stringify(payload),
          });
      onNotify(
        "success",
        `Sale ${res.sale.docNumber} ${editingSaleId ? "updated" : "saved"} (${paymentMode} • ${fmtMoney(res.sale.totalAmount)})`
      );
      setAllowNeg(false);
      setNegReason("");
      setEditingSaleId(null);
      setOpenAddSale(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Sale failed");
    } finally {
      setSavingSale(false);
    }
  }

  function startEditSale(s: SaleRow) {
    setEditingSaleId(s.id);
    setSaleDate(s.sale_date);
    setCustomerId(s.customer_id ?? "");
    setRouteId(s.route_id ?? "");
    setPaymentMode((s.payment_mode as "CASH" | "GPAY" | "CREDIT") ?? "CASH");
    setSaleItems(
      (s.items ?? []).length
        ? (s.items ?? []).map((it) => ({
            productId: it.productId,
            quantity: fmtQty(it.quantity),
            unitPrice: fmtQty(it.unitPrice),
          }))
        : [{ productId: products[0]?.id ?? "", quantity: "10", unitPrice: "26" }]
    );
    setOpenAddSale(true);
  }

  async function deleteSale(s: SaleRow) {
    if (!window.confirm(`Reverse / delete sale ${s.doc_number}?`)) return;
    try {
      await apiRequest(`/api/sales/${s.id}`, { method: "DELETE" });
      onNotify("success", `Sale ${s.doc_number} reversed`);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete failed");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">
              Product (Dropdown)
            </label>
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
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
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">
              Payment Mode
            </label>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as "" | "CASH" | "GPAY" | "CREDIT")}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
            >
              <option value="">All Modes</option>
              <option value="CASH">Cash Sales Only</option>
              <option value="GPAY">GPay Sales Only</option>
              <option value="CREDIT">No Cash Received (Credit)</option>
            </select>
          </div>
        </div>

        {canSale && (
          <button
            type="button"
            onClick={() => {
              setEditingSaleId(null);
              setSaleDate(today);
              const prod = products.find((p) => p.id === (selectedProductId || products[0]?.id));
              setSaleItems([
                {
                  productId: prod?.id ?? "",
                  quantity: "10",
                  unitPrice: fmtQty(prod?.currentRate ?? "26"),
                },
              ]);
              setOpenAddSale(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Sale (Multi-Item)
          </button>
        )}
      </div>

      {/* 4 Sales Breakdown Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Sales</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900">
            {fmtMoney(displayTotals?.salesAmount)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
            Qty: {fmtQty(displayTotals?.salesQty)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setModeFilter(modeFilter === "CASH" ? "" : "CASH")}
          className={`rounded-2xl border p-4 text-left shadow-sm transition ${
            modeFilter === "CASH"
              ? "border-emerald-500 bg-emerald-50"
              : "border-emerald-200 bg-white hover:bg-emerald-50/40"
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Cash Sales (Cash in Hand)</p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-700">
            {fmtMoney(displayTotals?.cashAmount)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
            Qty: {fmtQty(displayTotals?.cashQty)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setModeFilter(modeFilter === "GPAY" ? "" : "GPAY")}
          className={`rounded-2xl border p-4 text-left shadow-sm transition ${
            modeFilter === "GPAY"
              ? "border-sky-500 bg-sky-50"
              : "border-sky-200 bg-white hover:bg-sky-50/40"
          }`}
        >
          <p className="text-xs font-medium text-slate-500">GPay Sales (Separate)</p>
          <p className="mt-1 font-mono text-xl font-bold text-sky-700">
            {fmtMoney(displayTotals?.gpayAmount)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
            Qty: {fmtQty(displayTotals?.gpayQty)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setModeFilter(modeFilter === "CREDIT" ? "" : "CREDIT")}
          className={`rounded-2xl border p-4 text-left shadow-sm transition ${
            modeFilter === "CREDIT"
              ? "border-amber-500 bg-amber-50"
              : "border-amber-200 bg-white hover:bg-amber-50/40"
          }`}
        >
          <p className="text-xs font-medium text-slate-500">No Cash Received (Credit)</p>
          <p className="mt-1 font-mono text-xl font-bold text-amber-700">
            {fmtMoney(displayTotals?.notReceivedAmount)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
            Qty: {fmtQty(displayTotals?.notReceivedQty)}
          </p>
        </button>
      </div>

      {/* Product-wise Breakdown with Inline Manual Sheet Entry */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Product-Wise Sales Breakdown & Stock In Hand
            </h2>
            <p className="text-[11px] text-slate-500">
              Enter Sell Qty & Rate directly on any row below for Date: <span className="font-mono font-semibold text-slate-700">{today}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-emerald-50 px-2.5 py-1 font-mono text-xs font-semibold text-emerald-800">
              Total Remaining In Hand: {fmtQty(displayTotals?.inHandQty)}
            </span>
          </div>
        </div>

        {canSale && (
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
            <div className="flex flex-wrap items-end gap-2.5">
              <label className="text-[11px] font-medium text-slate-700">
                Customer
                <select
                  value={sheetCustomerId}
                  onChange={(e) => setSheetCustomerId(e.target.value)}
                  className="mt-0.5 block rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">Walk-in / Counter</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="text-[11px] font-medium text-slate-700">
                Payment Mode
                <div className="mt-0.5 flex overflow-hidden rounded-lg border border-slate-300 bg-white">
                  {(["CASH", "GPAY", "CREDIT"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSheetPaymentMode(m)}
                      className={`px-2.5 py-1.5 text-xs font-semibold transition ${
                        sheetPaymentMode === m
                          ? m === "CASH"
                            ? "bg-emerald-600 text-white"
                            : m === "GPAY"
                            ? "bg-sky-600 text-white"
                            : "bg-amber-600 text-white"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {m === "CREDIT" ? "NO CASH" : m}
                    </button>
                  ))}
                </div>
              </div>

              {canOverrideNeg && (
                <label className="flex items-center gap-1.5 pb-1.5 text-xs font-medium text-amber-800">
                  <input
                    type="checkbox"
                    checked={sheetAllowNeg}
                    onChange={(e) => setSheetAllowNeg(e.target.checked)}
                    className="rounded border-amber-400"
                  />
                  Allow Negative Stock
                </label>
              )}

              {canOverrideNeg && sheetAllowNeg && (
                <input
                  ref={manualNoteInputRef}
                  onKeyDown={handleManualNoteKeyDown}
                  value={sheetNegReason}
                  onChange={(e) => setSheetNegReason(e.target.value)}
                  placeholder="Override reason"
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {manualSaleEntries.length > 0 && (
                <span className="rounded-lg bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700 shadow-xs">
                  {manualSaleEntries.reduce((a, b) => a + b.qty, 0)} units • ₹{Math.round(manualSaleTotal)}
                </span>
              )}
              <button
                ref={manualSaveBtnRef}
                onKeyDown={handleManualSaveBtnKeyDown}
                type="button"
                disabled={savingSheet || !manualSaleEntries.length}
                onClick={() => void saveManualSales()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                {savingSheet ? "Saving..." : "Save Sales Sheet"}
              </button>
            </div>
          </div>
        )}

        <div
          ref={manualContainerRef}
          onKeyDown={handleManualContainerKeyDown}
          className="overflow-x-auto"
        >
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">Product</th>
                <th className="py-2 pr-3 text-right">Sold Qty</th>
                {canSale && (
                  <>
                    <th className="py-2 pr-2 text-right text-emerald-700">Sell Qty</th>
                    <th className="py-2 pr-2 text-right text-emerald-700">Rate ₹</th>
                  </>
                )}
                <th className="py-2 pr-3 text-right">Total Sales ₹</th>
                <th className="py-2 pr-3 text-right">Cash Sales ₹</th>
                <th className="py-2 pr-3 text-right">GPay ₹</th>
                <th className="py-2 pr-3 text-right">No Cash Received ₹</th>
                <th className="py-2 text-right">In Hand (Remaining)</th>
              </tr>
            </thead>
            <tbody>
              {filteredProductRows.map((row, idx) => {
                const prod = products.find((p) => p.id === row.productId);
                const defaultPrice = fmtQty(prod?.currentRate ?? "26");
                const sellQty = Number(sheetSaleQtys[row.productId] || 0);
                const projected = (Number(row.inHandQty) || 0) - sellQty;
                return (
                  <tr key={row.productId} className="border-b border-slate-100 last:border-none hover:bg-slate-50/60">
                    <td className="py-2 pr-3 font-medium text-slate-900">
                      <span className="mr-1.5 font-mono text-slate-500">{row.productCode}</span>
                      {row.productName}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono">{fmtQty(row.salesQty)}</td>
                    {canSale && (
                      <>
                        <td className="py-1.5 pr-2 text-right">
                          <input
                            data-manual-input="true"
                            data-row-idx={idx}
                            data-col-idx={0}
                            type="number"
                            min="0"
                            step="1"
                            placeholder="0"
                            aria-label={`${row.productCode} sell qty`}
                            value={sheetSaleQtys[row.productId] ?? ""}
                            onChange={(e) =>
                              setSheetSaleQtys((prev) => ({ ...prev, [row.productId]: e.target.value }))
                            }
                            onFocus={handleManualInputFocus}
                            onKeyDown={(e) => handleManualInputKeyDown(e, idx, 0)}
                            className="w-20 rounded-lg border border-emerald-300 bg-emerald-50/40 px-2 py-1 text-right font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                        <td className="py-1.5 pr-2 text-right">
                          <input
                            data-manual-input="true"
                            data-row-idx={idx}
                            data-col-idx={1}
                            type="number"
                            min="0"
                            step="1"
                            placeholder={defaultPrice}
                            aria-label={`${row.productCode} sell price`}
                            value={sheetSalePrices[row.productId] ?? ""}
                            onChange={(e) =>
                              setSheetSalePrices((prev) => ({ ...prev, [row.productId]: e.target.value }))
                            }
                            onFocus={handleManualInputFocus}
                            onKeyDown={(e) => handleManualInputKeyDown(e, idx, 1)}
                            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                      </>
                    )}
                    <td className="py-2 pr-3 text-right font-mono font-semibold">
                      {fmtMoney(row.salesAmount)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-emerald-700">
                      {fmtMoney(row.cashAmount)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-sky-700">
                      {fmtMoney(row.gpayAmount)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-amber-700">
                      {fmtMoney(row.notReceivedAmount)}
                    </td>
                    <td className="py-2 text-right font-mono font-bold text-emerald-700">
                      {fmtQty(row.inHandQty)}
                      {sellQty > 0 && (
                        <span
                          className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] ${
                            projected < 0
                              ? "bg-rose-100 text-rose-800"
                              : "bg-emerald-100 text-emerald-900"
                          }`}
                        >
                          → {fmtQty(projected)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Clickable Sales Register */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="mb-2 text-sm font-semibold text-slate-900">
          Sales Register (Click Row for Items)
        </h3>
        {filteredSales.length === 0 ? (
          <p className="text-xs text-slate-500">No sales entries match the current filter.</p>
        ) : (
          <div className="space-y-1.5">
            {filteredSales.map((s) => {
              const isOpen = expandedSaleId === s.id;
              return (
                <div key={s.id} className="rounded-xl border border-slate-100">
                  <button
                    type="button"
                    onClick={() => setExpandedSaleId(isOpen ? null : s.id)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-2">
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                      )}
                      <span className="font-mono font-semibold">{s.doc_number}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                        {s.payment_mode === "CREDIT" ? "NO CASH RECEIVED" : s.payment_mode}
                      </span>
                      <span className="text-slate-600">{s.customer_name ?? "Walk-in"}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-slate-500">{s.sale_date}</span>
                      <span className="font-mono font-bold text-slate-900">
                        {fmtMoney(s.total_amount)}
                      </span>
                    </div>
                  </button>
                  {isOpen && (
                    <div className="border-t border-slate-100 bg-slate-50 px-3 py-2 text-xs space-y-2">
                      {(s.items ?? []).map((it) => (
                        <div key={it.id} className="flex justify-between py-0.5">
                          <span>
                            {it.productCode} — {it.productName} ({fmtQty(it.quantity)} ×{" "}
                            {fmtMoney(it.unitPrice)})
                          </span>
                          <span className="font-mono font-semibold">{fmtMoney(it.lineTotal)}</span>
                        </div>
                      ))}
                      {canSale && (
                        <div className="flex justify-end gap-2 border-t border-slate-200 pt-1.5">
                          <button
                            type="button"
                            onClick={() => startEditSale(s)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] hover:bg-slate-100"
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteSale(s)}
                            className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3 w-3" /> Delete
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Click-to-Open Modal: Multi-Item Sale */}
      <ClickOpenModal
        open={openAddSale}
        title={editingSaleId ? "Edit Sale Entry" : "Add Sale Entry (Multiple Items)"}
        onClose={() => {
          setEditingSaleId(null);
          setOpenAddSale(false);
        }}
      >
        <form onSubmit={submitSale} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Sale Date</label>
              <input
                type="date"
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Customer / Shop</label>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="">Walk-in Counter Sale</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.customer_type})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Payment Mode</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { val: "CASH" as const, label: "Cash Sale" },
                { val: "GPAY" as const, label: "GPay" },
                { val: "CREDIT" as const, label: "No Cash Received" },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setPaymentMode(opt.val)}
                  className={`rounded-lg border px-2 py-2 text-xs font-semibold ${
                    paymentMode === opt.val
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-slate-200 text-slate-600"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Sale Items ({saleItems.length})
              </span>
              <button
                type="button"
                onClick={addSaleRow}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3 w-3" />
                Add Another Product
              </button>
            </div>

            {saleItems.map((row, idx) => {
              const lineTotal = (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0);
              return (
                <div
                  key={idx}
                  className="grid grid-cols-12 items-end gap-2 rounded-lg bg-white p-2 ring-1 ring-slate-200"
                >
                  <div className="col-span-5">
                    <label className="mb-0.5 block text-[10px] font-medium text-slate-500">
                      Product (In Hand)
                    </label>
                    <select
                      value={row.productId}
                      onChange={(e) => updateSaleRow(idx, { productId: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                    >
                      {products.map((p) => {
                        const inHand =
                          tradeSummary?.byProduct.find((b) => b.productId === p.id)?.inHandQty ?? "0";
                        return (
                          <option key={p.id} value={p.id}>
                            {p.code} — {p.name} (In Hand: {fmtQty(inHand)})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="col-span-3">
                    <label className="mb-0.5 block text-[10px] font-medium text-slate-500">
                      Qty
                    </label>
                    <input
                      type="text"
                      value={row.quantity}
                      onChange={(e) => updateSaleRow(idx, { quantity: e.target.value })}
                      required
                      className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="mb-0.5 block text-[10px] font-medium text-slate-500">
                      Price ₹
                    </label>
                    <input
                      type="text"
                      value={row.unitPrice}
                      onChange={(e) => updateSaleRow(idx, { unitPrice: e.target.value })}
                      required
                      className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="col-span-1 flex justify-end pb-1">
                    {saleItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeSaleRow(idx)}
                        className="rounded p-1 text-rose-600 hover:bg-rose-50"
                        title="Remove item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="col-span-12 text-right font-mono text-[11px] text-slate-500">
                    Line Total: {fmtMoney(lineTotal)}
                  </div>
                </div>
              );
            })}

            <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-xs font-bold text-slate-900">
              <span>Grand Total</span>
              <span className="font-mono text-slate-900">{fmtMoney(grandTotalNum)}</span>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Route (optional)</label>
            <select
              value={routeId}
              onChange={(e) => setRouteId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="">Counter / Direct</option>
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {canOverrideNeg && (
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={allowNeg}
                  onChange={(e) => setAllowNeg(e.target.checked)}
                />
                Authorize negative stock override
              </label>
              {allowNeg && (
                <input
                  type="text"
                  value={negReason}
                  onChange={(e) => setNegReason(e.target.value)}
                  placeholder="Required override reason"
                  required
                  className="w-full rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs"
                />
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={savingSale}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {savingSale ? "Saving..." : `Confirm Sale (${fmtMoney(grandTotalNum)})`}
          </button>
        </form>
      </ClickOpenModal>
    </div>
  );
}
