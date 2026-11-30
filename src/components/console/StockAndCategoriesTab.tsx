"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  History,
  Package,
  Pencil,
  RotateCcw,
  Search,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { ClickOpenModal } from "./ClickOpenPanel";
import { useManualEntryKeyboard } from "./useManualEntryKeyboard";
import {
  apiRequest,
  fmtMoney,
  fmtQty,
  type MovementRow,
  type SharedTabProps,
  type StockRow,
} from "./types";

interface Props extends SharedTabProps {
  stock: StockRow[];
  movements: MovementRow[];
}

const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  PURCHASE: "Purchase",
  SALE: "Sale",
  DELIVERY: "Delivery",
  DAMAGE: "Damage",
  RETURN_RESTOCK: "Return Restock",
  MANUAL_ADJUSTMENT: "Manual Entry",
  REVERSAL: "Reversal",
  OPENING: "Opening",
};

function categoryStyle(code: string) {
  switch (code) {
    case "IN":
      return {
        dot: "bg-emerald-500",
        badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
        ring: "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500",
        hint: "Stock Purchase / Added",
      };
    case "HOME":
      return {
        dot: "bg-amber-500",
        badge: "bg-amber-50 text-amber-800 border-amber-200",
        ring: "border-amber-500 bg-amber-50/60 ring-1 ring-amber-500",
        hint: "Home / Internal Use",
      };
    case "LESS":
      return {
        dot: "bg-rose-500",
        badge: "bg-rose-50 text-rose-700 border-rose-200",
        ring: "border-rose-500 bg-rose-50/60 ring-1 ring-rose-500",
        hint: "Stock Less / Deducted",
      };
    default:
      return {
        dot: "bg-sky-500",
        badge: "bg-sky-50 text-sky-800 border-sky-200",
        ring: "border-sky-500 bg-sky-50/60 ring-1 ring-sky-500",
        hint: "Remaining Stock In Hand",
      };
  }
}

export function StockAndCategoriesTab({
  today,
  user,
  products,
  categories,
  stock,
  movements,
  onNotify,
  onRefresh,
}: Props) {
  const [activeView, setActiveView] = useState<"SHEET" | "LEDGER">("SHEET");
  const [filterProductId, setFilterProductId] = useState("");
  const [searchText, setSearchText] = useState("");
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState("");
  const [openCatConfig, setOpenCatConfig] = useState(false);

  // Inline Manual Sheet Entry state
  const [sheetAddCat, setSheetAddCat] = useState("IN");
  const [sheetLessCat, setSheetLessCat] = useState("LESS");
  const [sheetReason, setSheetReason] = useState("");
  const [sheetAllowNeg, setSheetAllowNeg] = useState(false);
  const [sheetAddQtys, setSheetAddQtys] = useState<Record<string, string>>({});
  const [sheetLessQtys, setSheetLessQtys] = useState<Record<string, string>>({});
  const [savingSheet, setSavingSheet] = useState(false);

  // Category Definition modal state
  const [editCat, setEditCat] = useState(categories[0]?.code ?? "IN");
  const [catDesc, setCatDesc] = useState(categories[0]?.description ?? "");
  const [catDir, setCatDir] = useState<"IN" | "OUT" | "NEUTRAL">(
    (categories[0]?.direction as "IN" | "OUT" | "NEUTRAL") || "NEUTRAL"
  );
  const [savingCat, setSavingCat] = useState(false);

  // Edit Stock Movement modal state
  const [openEditStock, setOpenEditStock] = useState(false);
  const [editingMovement, setEditingMovement] = useState<MovementRow | null>(null);
  const [editDirection, setEditDirection] = useState<"ADD" | "LESS">("ADD");
  const [editCategory, setEditCategory] = useState("IN");
  const [editQty, setEditQty] = useState("");
  const [editReason, setEditReason] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const reversedMovementIds = useMemo(() => {
    return new Set(
      movements
        .map((m) => m.reversed_movement_id)
        .filter((id): id is string => Boolean(id))
    );
  }, [movements]);

  const todayActiveAdjustments = useMemo(() => {
    return movements.filter(
      (m) =>
        m.movement_date === today &&
        m.movement_type === "MANUAL_ADJUSTMENT" &&
        !m.is_reversal &&
        !reversedMovementIds.has(m.id)
    );
  }, [movements, today, reversedMovementIds]);

  function startEditStockMovement(m: MovementRow) {
    const isLess = m.qty_delta.startsWith("-");
    const qtyVal = fmtQty(Math.abs(Number(m.qty_delta) || 0));
    setEditingMovement(m);
    setEditDirection(isLess ? "LESS" : "ADD");
    setEditCategory(m.category_code);
    setEditQty(qtyVal);
    setEditReason(m.negative_override_reason || "");
    setOpenEditStock(true);
  }

  async function submitEditStock(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMovement) return;
    setSavingEdit(true);
    try {
      // 1. Reverse the existing movement
      const reversedDelta = editingMovement.qty_delta.startsWith("-")
        ? editingMovement.qty_delta.slice(1)
        : `-${editingMovement.qty_delta}`;
      await apiRequest("/api/inventory/movements", {
        method: "POST",
        body: JSON.stringify({
          productId: editingMovement.product_id,
          categoryCode: editingMovement.category_code,
          movementType: "REVERSAL",
          quantityDelta: reversedDelta,
          unitCost: editingMovement.unit_cost,
          movementDate: today,
          reversedMovementId: editingMovement.id,
          allowNegativeStock: canOverrideNeg,
          reason: `Reversal for edit / correction`,
        }),
      });

      const newQtyNum = Number(editQty) || 0;
      if (newQtyNum > 0) {
        // 2. Post updated movement
        const newDelta = editDirection === "LESS" ? `-${newQtyNum}` : `${newQtyNum}`;
        await apiRequest("/api/inventory/movements", {
          method: "POST",
          body: JSON.stringify({
            productId: editingMovement.product_id,
            categoryCode: editCategory,
            movementType: "MANUAL_ADJUSTMENT",
            quantityDelta: newDelta,
            unitCost: editingMovement.unit_cost,
            movementDate: today,
            allowNegativeStock: canOverrideNeg ? sheetAllowNeg : false,
            reason: editReason || `Stock adjustment update for ${editingMovement.product_code}`,
          }),
        });
        onNotify(
          "success",
          `${editingMovement.product_code}: Adjustment updated to ${editDirection === "LESS" ? "−" : "+"}${newQtyNum}`
        );
      } else {
        onNotify(
          "success",
          `${editingMovement.product_code}: Adjustment updated to 0 (reversed)`
        );
      }

      setOpenEditStock(false);
      setEditingMovement(null);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Edit stock failed");
    } finally {
      setSavingEdit(false);
    }
  }

  const canWriteInv = user.permissions.includes("inventory.write");
  const canOverrideNeg = user.permissions.includes("inventory.override_negative");
  const canManageSettings = user.permissions.includes("settings.manage");

  const filteredStock = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return stock.filter((s) => {
      if (filterProductId && s.productId !== filterProductId) return false;
      if (
        q &&
        !s.productCode.toLowerCase().includes(q) &&
        !s.productName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [stock, filterProductId, searchText]);

  const productMovements = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return movements.filter((m) => {
      if (filterProductId && m.product_id !== filterProductId) return false;
      if (
        q &&
        !m.product_code.toLowerCase().includes(q) &&
        !m.product_name.toLowerCase().includes(q) &&
        !m.category_code.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [movements, filterProductId, searchText]);

  const filteredMovements = useMemo(
    () =>
      productMovements.filter(
        (m) => !selectedCategoryFilter || m.category_code === selectedCategoryFilter
      ),
    [productMovements, selectedCategoryFilter]
  );

  // Clean KPI totals for the active filter
  const totalInHandNum = filteredStock.reduce((acc, s) => acc + (Number(s.onHand) || 0), 0);
  const totalInNum = filteredStock.reduce((acc, s) => acc + (Number(s.totalIn) || 0), 0);
  const totalOutNum = filteredStock.reduce((acc, s) => acc + (Number(s.totalOut) || 0), 0);
  const totalValueNum = filteredStock.reduce(
    (acc, s) => acc + (Number(s.inventoryValue) || 0),
    0
  );

  const batchItems = useMemo(() => {
    const adds: Array<{
      productId: string;
      categoryCode: string;
      movementType: "MANUAL_ADJUSTMENT";
      quantityDelta: string;
      movementDate: string;
      allowNegativeStock: boolean;
      reason: string;
    }> = [];
    const lesses: typeof adds = [];

    for (const s of stock) {
      const addVal = Number(sheetAddQtys[s.productId] || 0);
      const lessVal = Number(sheetLessQtys[s.productId] || 0);
      if (addVal > 0) {
        adds.push({
          productId: s.productId,
          categoryCode: sheetAddCat,
          movementType: "MANUAL_ADJUSTMENT",
          quantityDelta: String(addVal),
          movementDate: today,
          allowNegativeStock: canOverrideNeg && sheetAllowNeg,
          reason: sheetReason.trim() || `Manual +${addVal} (${sheetAddCat})`,
        });
      }
      if (lessVal > 0) {
        lesses.push({
          productId: s.productId,
          categoryCode: sheetLessCat,
          movementType: "MANUAL_ADJUSTMENT",
          quantityDelta: `-${lessVal}`,
          movementDate: today,
          allowNegativeStock: canOverrideNeg && sheetAllowNeg,
          reason: sheetReason.trim() || `Manual -${lessVal} (${sheetLessCat})`,
        });
      }
    }
    return [...adds, ...lesses];
  }, [stock, sheetAddQtys, sheetLessQtys, sheetAddCat, sheetLessCat, today, canOverrideNeg, sheetAllowNeg, sheetReason]);

  const totalSheetAdd = stock.reduce((acc, s) => acc + (Number(sheetAddQtys[s.productId] || 0) || 0), 0);
  const totalSheetLess = stock.reduce((acc, s) => acc + (Number(sheetLessQtys[s.productId] || 0) || 0), 0);

  function clearSheetInputs() {
    setSheetAddQtys({});
    setSheetLessQtys({});
    setSheetReason("");
  }

  async function saveManualStockSheet() {
    if (!batchItems.length) {
      onNotify("error", "Enter at least one + Add Qty or − Less Qty in the table");
      return;
    }
    setSavingSheet(true);
    try {
      const res = await apiRequest<{ movements: Array<{ id: string }> }>(
        "/api/inventory/movements/batch",
        {
          method: "POST",
          body: JSON.stringify({ items: batchItems }),
        }
      );
      clearSheetInputs();
      onNotify(
        "success",
        `Saved ${res.movements.length} stock update${res.movements.length > 1 ? "s" : ""} (+${totalSheetAdd} / −${totalSheetLess})`
      );
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Batch stock update failed");
    } finally {
      setSavingSheet(false);
    }
  }

  async function applyStockRow(rowIdx: number) {
    const s = filteredStock[rowIdx];
    if (!s) return;

    const addRaw = sheetAddQtys[s.productId];
    const lessRaw = sheetLessQtys[s.productId];
    const isAddZero = addRaw !== undefined && addRaw.trim() !== "" && Number(addRaw) === 0;
    const isLessZero = lessRaw !== undefined && lessRaw.trim() !== "" && Number(lessRaw) === 0;
    const addVal = Number(addRaw || 0) || 0;
    const lessVal = Number(lessRaw || 0) || 0;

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

    const matchingAdd = todayActiveAdjustments.find(
      (m) => m.product_id === s.productId && !m.qty_delta.startsWith("-")
    );
    const matchingLess = todayActiveAdjustments.find(
      (m) => m.product_id === s.productId && m.qty_delta.startsWith("-")
    );

    const hasAddAdj = Boolean(matchingAdd);
    const hasLessAdj = Boolean(matchingLess);

    const isNoOp =
      (addRaw === undefined || addRaw.trim() === "" || (isAddZero && !hasAddAdj)) &&
      (lessRaw === undefined || lessRaw.trim() === "" || (isLessZero && !hasLessAdj));

    if (isNoOp) {
      setSheetAddQtys((prev) => {
        const next = { ...prev };
        delete next[s.productId];
        return next;
      });
      setSheetLessQtys((prev) => {
        const next = { ...prev };
        delete next[s.productId];
        return next;
      });
      advanceToNextRow();
      return;
    }

    setSavingSheet(true);
    try {
      const messages: string[] = [];

      // 1. Revert matching adjustments if explicit 0 was entered
      if (isAddZero && matchingAdd) {
        await reverseMovement(matchingAdd);
        messages.push(`${s.productCode}: +Add stock reset to 0`);
      }
      if (isLessZero && matchingLess) {
        await reverseMovement(matchingLess);
        messages.push(`${s.productCode}: −Less stock reset to 0`);
      }

      // 2. Add new movements if > 0
      const items: Array<{
        productId: string;
        movementType: "MANUAL_ADJUSTMENT";
        categoryCode: string;
        quantity: string;
        reason?: string;
        allowNegativeStock?: boolean;
        movementDate: string;
      }> = [];

      if (addVal > 0) {
        items.push({
          productId: s.productId,
          movementType: "MANUAL_ADJUSTMENT",
          categoryCode: sheetAddCat,
          quantity: String(addVal),
          reason: sheetReason.trim() || `Manual +${addVal} (${sheetAddCat}) - ${s.productCode}`,
          movementDate: today,
        });
      }

      if (lessVal > 0) {
        items.push({
          productId: s.productId,
          movementType: "MANUAL_ADJUSTMENT",
          categoryCode: sheetLessCat,
          quantity: String(lessVal),
          reason: sheetReason.trim() || `Manual -${lessVal} (${sheetLessCat}) - ${s.productCode}`,
          allowNegativeStock: canOverrideNeg ? sheetAllowNeg : false,
          movementDate: today,
        });
      }

      if (items.length > 0) {
        await apiRequest<{ movements: Array<{ id: string }> }>(
          "/api/inventory/movements/batch",
          {
            method: "POST",
            body: JSON.stringify({ items }),
          }
        );
        messages.push(`${s.productCode}: ${addVal > 0 ? `+${addVal}` : ""}${lessVal > 0 ? ` −${lessVal}` : ""} Stock applied!`);
      }

      // Clear this specific row's draft
      setSheetAddQtys((prev) => {
        const next = { ...prev };
        delete next[s.productId];
        return next;
      });
      setSheetLessQtys((prev) => {
        const next = { ...prev };
        delete next[s.productId];
        return next;
      });

      if (messages.length > 0) {
        onNotify("success", messages.join(" • "));
        await onRefresh();
      }

      advanceToNextRow();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Row stock apply failed");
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
    onApplyRow: applyStockRow,
    onApplyAll: saveManualStockSheet,
    hasEntries: batchItems.length > 0,
    isSaving: savingSheet,
    onEmpty: () =>
      onNotify("error", "Enter at least one + Add Qty or − Less Qty before applying"),
  });

  async function reverseMovement(mov: MovementRow) {
    try {
      const reversedDelta = mov.qty_delta.startsWith("-")
        ? mov.qty_delta.slice(1)
        : `-${mov.qty_delta}`;
      await apiRequest("/api/inventory/movements", {
        method: "POST",
        body: JSON.stringify({
          productId: mov.product_id,
          categoryCode: mov.category_code,
          movementType: "REVERSAL",
          quantityDelta: reversedDelta,
          unitCost: mov.unit_cost,
          movementDate: today,
          reversedMovementId: mov.id,
          allowNegativeStock: canOverrideNeg,
          reason: `Reversal of movement ${mov.id}`,
        }),
      });
      onNotify("success", `Reverted ${mov.product_code} (${mov.category_code})`);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Reversal failed");
    }
  }

  function openCategorySettings(code?: string) {
    const targetCode = code ?? categories[0]?.code ?? "IN";
    const found = categories.find((c) => c.code === targetCode);
    setEditCat(targetCode);
    setCatDesc(found?.description && found.description !== "DEFINITION PENDING" ? found.description : "");
    setCatDir(((found?.direction as "IN" | "OUT" | "NEUTRAL") || "NEUTRAL"));
    setOpenCatConfig(true);
  }

  async function saveCategoryDef(e: React.FormEvent) {
    e.preventDefault();
    if (!catDesc.trim()) return;
    setSavingCat(true);
    try {
      await apiRequest(`/api/stock-categories/${editCat}`, {
        method: "PATCH",
        body: JSON.stringify({
          description: catDesc.trim(),
          direction: catDir,
          isDefinitionPending: false,
        }),
      });
      onNotify("success", `Saved description for ${editCat}`);
      setOpenCatConfig(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to update category");
    } finally {
      setSavingCat(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. Sleek Minimal Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Package className="h-4 w-4" />
            </span>
            <div>
              <span className="text-[10px] uppercase tracking-wide text-slate-400">Stock In Hand</span>
              <p className="font-mono text-sm font-bold text-slate-900">{fmtQty(totalInHandNum)} units</p>
            </div>
          </div>
          <div className="h-6 w-px bg-slate-200 hidden sm:block" />
          <div>
            <span className="text-[10px] uppercase tracking-wide text-slate-400">Total In (+)</span>
            <p className="font-mono text-sm font-bold text-emerald-700">+{fmtQty(totalInNum)}</p>
          </div>
          <div className="h-6 w-px bg-slate-200 hidden sm:block" />
          <div>
            <span className="text-[10px] uppercase tracking-wide text-slate-400">Total Out (−)</span>
            <p className="font-mono text-sm font-bold text-rose-700">−{fmtQty(totalOutNum)}</p>
          </div>
          <div className="h-6 w-px bg-slate-200 hidden sm:block" />
          <div>
            <span className="text-[10px] uppercase tracking-wide text-slate-400">Valuation</span>
            <p className="font-mono text-sm font-bold text-slate-900">{fmtMoney(totalValueNum)}</p>
          </div>
        </div>

        {canManageSettings && (
          <button
            type="button"
            onClick={() => openCategorySettings()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 transition"
          >
            <Settings className="h-3.5 w-3.5 text-slate-400" />
            <span>Categories</span>
          </button>
        )}
      </div>

      {/* 3. Main Card with Clean Switcher + Search/Filter Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* Card Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          {/* Segmented View Switcher */}
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveView("SHEET")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeView === "SHEET"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Package className="h-3.5 w-3.5 text-emerald-600" />
              Stock Sheet (Add / Less)
            </button>
            <button
              type="button"
              onClick={() => setActiveView("LEDGER")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeView === "LEDGER"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <History className="h-3.5 w-3.5 text-slate-500" />
              Movement History
              <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                {filteredMovements.length}
              </span>
            </button>
          </div>

          {/* Search & Product Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search product..."
                className="w-40 rounded-lg border border-slate-300 bg-white py-1.5 pr-7 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none sm:w-48"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText("")}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <select
              value={filterProductId}
              onChange={(e) => setFilterProductId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">All Products ({products.length})</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>

            {canManageSettings && (
              <button
                type="button"
                onClick={() => openCategorySettings()}
                title="Category Settings"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Settings className="h-3.5 w-3.5 text-slate-500" />
                <span className="hidden sm:inline">Categories</span>
              </button>
            )}
          </div>
        </div>

        {/* VIEW A: Clean Stock Sheet */}
        {activeView === "SHEET" ? (
          <div>
            {/* Compact Inline Manual Action Bar */}
            {canWriteInv && (
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                    <span className="block text-[10px] font-medium uppercase tracking-wide text-slate-400">
                      Entry Date
                    </span>
                    <span className="font-mono text-xs font-semibold text-slate-800">{today}</span>
                  </div>

                  <label className="text-[11px] font-medium text-slate-600">
                    Add Category
                    <select
                      value={sheetAddCat}
                      onChange={(e) => setSheetAddCat(e.target.value)}
                      className="mt-0.5 block rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                    >
                      {categories.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-[11px] font-medium text-slate-600">
                    Less Category
                    <select
                      value={sheetLessCat}
                      onChange={(e) => setSheetLessCat(e.target.value)}
                      className="mt-0.5 block rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                    >
                      {categories.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-[11px] font-medium text-slate-600">
                    Note / Reason
                    <input
                      ref={manualNoteInputRef}
                      onKeyDown={handleManualNoteKeyDown}
                      value={sheetReason}
                      onChange={(e) => setSheetReason(e.target.value)}
                      placeholder="e.g. Morning load / Home use"
                      className="mt-0.5 block w-48 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 sm:w-56"
                    />
                  </label>

                  {canOverrideNeg && (
                    <label className="flex cursor-pointer items-center gap-1.5 pb-1.5 text-xs font-medium text-amber-800">
                      <input
                        type="checkbox"
                        checked={sheetAllowNeg}
                        onChange={(e) => setSheetAllowNeg(e.target.checked)}
                        className="rounded border-amber-400"
                      />
                      Allow Negative
                    </label>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {batchItems.length > 0 && (
                    <>
                      <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-800">
                        +{totalSheetAdd} / −{totalSheetLess} ({batchItems.length}{" "}
                        {batchItems.length === 1 ? "row" : "rows"})
                      </span>
                      <button
                        type="button"
                        onClick={clearSheetInputs}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Clear
                      </button>
                    </>
                  )}
                  <button
                    ref={manualSaveBtnRef}
                    onKeyDown={handleManualSaveBtnKeyDown}
                    type="button"
                    disabled={savingSheet || !batchItems.length}
                    onClick={() => void saveManualStockSheet()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {savingSheet ? "Saving..." : "Apply Stock Update"}
                  </button>
                </div>
              </div>
            )}

            {/* Today's Stock Adjustments (Quick Re-edit) */}
            {todayActiveAdjustments.length > 0 && (
              <div className="border-b border-emerald-100 bg-emerald-50/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-xs font-semibold text-emerald-950">
                      Today&apos;s Adjustments ({todayActiveAdjustments.length}{" "}
                      {todayActiveAdjustments.length === 1 ? "entry" : "entries"})
                    </span>
                    <span className="text-[11px] text-slate-500">Click &quot;Edit&quot; to change or set to 0</span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {todayActiveAdjustments.map((m) => {
                    const isLess = m.qty_delta.startsWith("-");
                    const qtyNum = Math.abs(Number(m.qty_delta) || 0);
                    return (
                      <div
                        key={m.id}
                        className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-xs shadow-2xs hover:border-emerald-300 transition"
                      >
                        <div className="flex items-center gap-1.5 font-medium">
                          <span className="font-semibold text-slate-900">{m.product_name}</span>
                          <span className="text-slate-300">•</span>
                          <span
                            className={`font-mono font-bold ${
                              isLess ? "text-rose-700" : "text-emerald-700"
                            }`}
                          >
                            {isLess ? `−${fmtQty(qtyNum)}` : `+${fmtQty(qtyNum)}`}
                          </span>
                          <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] font-mono text-slate-600">
                            {m.category_code}
                          </span>
                        </div>
                        {canWriteInv && (
                          <div className="ml-1 flex items-center gap-1 border-l border-slate-200 pl-2">
                            <button
                              type="button"
                              onClick={() => startEditStockMovement(m)}
                              className="inline-flex items-center gap-0.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition shadow-2xs"
                              title="Edit this adjustment"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void reverseMovement(m)}
                              className="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100 transition shadow-2xs"
                              title="Revert / cancel this adjustment"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Clean, Spacious 7-Column Stock Table */}
            <div
              ref={manualContainerRef}
              onKeyDown={handleManualContainerKeyDown}
              className="overflow-x-auto"
            >
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/40 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-2.5 pr-3 pl-4">Product</th>
                    <th className="py-2.5 px-3 text-right">In (+)</th>
                    <th className="py-2.5 px-3 text-right">Out (−)</th>
                    <th className="py-2.5 px-3 text-right">In Hand</th>
                    {canWriteInv && (
                      <>
                        <th className="py-2.5 px-2 text-right text-emerald-700">+ Add Qty</th>
                        <th className="py-2.5 px-2 text-right text-rose-700">− Less Qty</th>
                      </>
                    )}
                    <th className="py-2.5 pr-4 pl-3 text-right">Stock Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStock.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canWriteInv ? 7 : 5}
                        className="px-4 py-8 text-center text-xs text-slate-500"
                      >
                        No matching products found.
                      </td>
                    </tr>
                  ) : (
                    filteredStock.map((s, idx) => {
                      const addVal = Number(sheetAddQtys[s.productId] || 0) || 0;
                      const lessVal = Number(sheetLessQtys[s.productId] || 0) || 0;
                      const currentHand = Number(s.onHand) || 0;
                      const projected = currentHand + addVal - lessVal;
                      const hasDraft = addVal > 0 || lessVal > 0;

                      const activeAdd = todayActiveAdjustments.find(
                        (m) => m.product_id === s.productId && !m.qty_delta.startsWith("-")
                      );
                      const activeLess = todayActiveAdjustments.find(
                        (m) => m.product_id === s.productId && m.qty_delta.startsWith("-")
                      );

                      return (
                        <tr
                          key={s.productId}
                          className={`transition hover:bg-slate-50/90 ${
                            hasDraft ? "bg-emerald-50/25" : ""
                          }`}
                        >
                          <td className="py-2.5 pr-3 pl-4">
                            <div className="flex items-center gap-2">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                                <Package className="h-3.5 w-3.5" />
                              </span>
                              <span className="font-mono text-xs font-semibold text-slate-700">
                                {s.productCode}
                              </span>
                              <span className="font-semibold text-slate-900">{s.productName}</span>
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono font-medium text-emerald-700">
                            {Number(s.totalIn) > 0 ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <span>+{fmtQty(s.totalIn)}</span>
                                {canWriteInv && activeAdd && (
                                  <button
                                    type="button"
                                    onClick={() => startEditStockMovement(activeAdd)}
                                    className="inline-flex items-center gap-0.5 rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 shadow-2xs transition hover:bg-emerald-100 hover:text-emerald-800"
                                    title={`Re-edit +Add for ${s.productCode}`}
                                  >
                                    <Pencil className="h-2.5 w-2.5" /> Edit
                                  </button>
                                )}
                              </div>
                            ) : (
                              "0"
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono font-medium text-rose-700">
                            {Number(s.totalOut) > 0 ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <span>−{fmtQty(s.totalOut)}</span>
                                {canWriteInv && activeLess && (
                                  <button
                                    type="button"
                                    onClick={() => startEditStockMovement(activeLess)}
                                    className="inline-flex items-center gap-0.5 rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 shadow-2xs transition hover:bg-rose-100 hover:text-rose-800"
                                    title={`Re-edit −Less for ${s.productCode}`}
                                  >
                                    <Pencil className="h-2.5 w-2.5" /> Edit
                                  </button>
                                )}
                              </div>
                            ) : (
                              "0"
                            )}
                          </td>

                          <td className="py-3 px-3 text-right font-mono">
                            <span
                              className={`inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-bold ${
                                currentHand > 0
                                  ? "bg-emerald-50 text-emerald-800"
                                  : currentHand < 0
                                  ? "bg-rose-50 text-rose-800"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {fmtQty(s.onHand)}
                            </span>
                            {hasDraft && (
                              <span
                                className={`ml-1.5 inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                  projected < 0
                                    ? "bg-rose-100 text-rose-800"
                                    : "bg-emerald-100 text-emerald-900"
                                }`}
                              >
                                → {fmtQty(projected)}
                              </span>
                            )}
                          </td>

                          {canWriteInv && (
                            <>
                              <td className="py-2.5 px-2 text-right">
                                <input
                                  data-manual-input="true"
                                  data-row-idx={idx}
                                  data-col-idx={0}
                                  type="number"
                                  min="0"
                                  step="1"
                                  placeholder="0"
                                  aria-label={`${s.productCode} manual add qty`}
                                  value={sheetAddQtys[s.productId] ?? ""}
                                  onChange={(e) =>
                                    setSheetAddQtys((prev) => ({
                                      ...prev,
                                      [s.productId]: e.target.value,
                                    }))
                                  }
                                  onFocus={handleManualInputFocus}
                                  onKeyDown={(e) => handleManualInputKeyDown(e, idx, 0)}
                                  className="w-20 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-right font-mono text-xs text-slate-900 placeholder:text-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 focus:outline-none"
                                />
                              </td>
                              <td className="py-2.5 px-2 text-right">
                                <input
                                  data-manual-input="true"
                                  data-row-idx={idx}
                                  data-col-idx={1}
                                  type="number"
                                  min="0"
                                  step="1"
                                  placeholder="0"
                                  aria-label={`${s.productCode} manual less qty`}
                                  value={sheetLessQtys[s.productId] ?? ""}
                                  onChange={(e) =>
                                    setSheetLessQtys((prev) => ({
                                      ...prev,
                                      [s.productId]: e.target.value,
                                    }))
                                  }
                                  onFocus={handleManualInputFocus}
                                  onKeyDown={(e) => handleManualInputKeyDown(e, idx, 1)}
                                  className="w-20 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-right font-mono text-xs text-slate-900 placeholder:text-slate-300 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/15 focus:outline-none"
                                />
                              </td>
                            </>
                          )}

                          <td className="py-3 pr-4 pl-3 text-right font-mono font-medium text-slate-700">
                            {fmtMoney(s.inventoryValue)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* VIEW B: Clean Movement History / Ledger */
          <div>
            {/* Category Filter Chips */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryFilter("")}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    selectedCategoryFilter === ""
                      ? "bg-slate-900 text-white"
                      : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  All Categories ({productMovements.length})
                </button>
                {categories.map((c) => {
                  const count = productMovements.filter((m) => m.category_code === c.code).length;
                  const active = selectedCategoryFilter === c.code;
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => setSelectedCategoryFilter(active ? "" : c.code)}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                        active
                          ? "bg-emerald-600 text-white"
                          : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {c.code} ({count})
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] text-slate-500">
                Showing {Math.min(filteredMovements.length, 60)} of {filteredMovements.length} entries
              </span>
            </div>

            {filteredMovements.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-xs font-medium text-slate-600">
                  No stock movements recorded for this filter yet.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveView("SHEET")}
                  className="mt-2 text-xs font-semibold text-emerald-700 hover:underline"
                >
                  Go to Stock Sheet to enter + Add / − Less
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/40 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2.5 pr-3 pl-4">Date</th>
                      <th className="py-2.5 px-3">Product</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Entry Type</th>
                      <th className="py-2.5 px-3 text-right">Qty Change</th>
                      <th className="py-2.5 px-3 text-right">Unit Cost</th>
                      <th className="py-2.5 pr-4 pl-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMovements.slice(0, 60).map((m) => {
                      const isPositive = Number(m.qty_delta) > 0;
                      const style = categoryStyle(m.category_code);
                      return (
                        <tr key={m.id} className="transition hover:bg-slate-50/80">
                          <td className="py-2.5 pr-3 pl-4 font-mono text-slate-700">
                            {m.movement_date}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                              {m.product_code}
                            </span>
                            <span className="font-medium text-slate-900">{m.product_name}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${style.badge}`}
                            >
                              {m.category_code}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {MOVEMENT_TYPE_LABELS[m.movement_type] ?? m.movement_type}
                            {m.negative_override_reason && (
                              <span className="ml-1.5 text-[10px] text-amber-700">
                                ({m.negative_override_reason})
                              </span>
                            )}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono font-bold ${
                              isPositive ? "text-emerald-700" : "text-rose-700"
                            }`}
                          >
                            {isPositive ? `+${fmtQty(m.qty_delta)}` : fmtQty(m.qty_delta)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                            {fmtMoney(m.unit_cost)}
                          </td>
                          <td className="py-2.5 pr-4 pl-3 text-right">
                            {canWriteInv && !m.is_reversal && !reversedMovementIds.has(m.id) ? (
                              <div className="inline-flex items-center justify-end gap-1">
                                {m.movement_type === "MANUAL_ADJUSTMENT" && (
                                  <button
                                    type="button"
                                    onClick={() => startEditStockMovement(m)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 shadow-2xs hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                                  >
                                    <Pencil className="h-3 w-3" />
                                    Edit
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void reverseMovement(m)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 shadow-2xs hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Reverse
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400">Reversed</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Clean Modal: Customize Stock Category */}
      <ClickOpenModal
        open={openCatConfig}
        title="Customize Stock Category (IN / HOME / LESS / HAND)"
        onClose={() => setOpenCatConfig(false)}
      >
        <form onSubmit={saveCategoryDef} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] font-medium text-slate-700">
              Category Code
              <select
                value={editCat}
                onChange={(e) => {
                  const next = e.target.value;
                  const found = categories.find((c) => c.code === next);
                  setEditCat(next);
                  setCatDesc(
                    found?.description && found.description !== "DEFINITION PENDING"
                      ? found.description
                      : ""
                  );
                  setCatDir(((found?.direction as "IN" | "OUT" | "NEUTRAL") || "NEUTRAL"));
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                {categories.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[11px] font-medium text-slate-700">
              Default Flow Direction
              <select
                value={catDir}
                onChange={(e) => setCatDir(e.target.value as "IN" | "OUT" | "NEUTRAL")}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="IN">IN (Adds Stock)</option>
                <option value="OUT">OUT (Deducts Stock)</option>
                <option value="NEUTRAL">NEUTRAL (Flexible)</option>
              </select>
            </label>
          </div>
          <label className="block text-[11px] font-medium text-slate-700">
            Friendly Description
            <input
              type="text"
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              placeholder="e.g., Daily plant purchase stock"
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </label>
          <button
            type="submit"
            disabled={savingCat}
            className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {savingCat ? "Saving..." : "Save Category Note"}
          </button>
        </form>
      </ClickOpenModal>
      {/* Click-to-Open Modal: Edit Stock Adjustment */}
      <ClickOpenModal
        open={openEditStock}
        title="Edit Stock Adjustment"
        onClose={() => {
          setEditingMovement(null);
          setOpenEditStock(false);
        }}
      >
        <form onSubmit={submitEditStock} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Product</label>
            <input
              type="text"
              readOnly
              value={editingMovement ? `${editingMovement.product_code} — ${editingMovement.product_name}` : ""}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-medium text-slate-800 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Direction</label>
              <select
                value={editDirection}
                onChange={(e) => setEditDirection(e.target.value as "ADD" | "LESS")}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="ADD">+ Add Stock (IN)</option>
                <option value="LESS">− Less Stock (OUT)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
              <select
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                {categories.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Quantity <span className="font-normal text-slate-400">(enter 0 to remove adjustment)</span>
            </label>
            <input
              type="number"
              min="0"
              step="1"
              value={editQty}
              onChange={(e) => setEditQty(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs font-bold"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Note / Reason</label>
            <input
              type="text"
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="e.g. Corrected stock count"
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={savingEdit}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {savingEdit
              ? "Updating..."
              : Number(editQty) === 0
              ? "Remove / Reset to 0"
              : `Update Stock Adjustment (${editDirection === "ADD" ? "+" : "−"}${editQty || 0})`}
          </button>
        </form>
      </ClickOpenModal>
    </div>
  );
}
