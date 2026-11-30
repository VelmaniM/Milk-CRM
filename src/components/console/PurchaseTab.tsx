"use client";

import React, { useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Package, Pencil, Plus, Trash2 } from "lucide-react";
import { ClickOpenModal } from "./ClickOpenPanel";
import { useManualEntryKeyboard } from "./useManualEntryKeyboard";
import {
  apiRequest,
  fmtMoney,
  fmtQty,
  type DamageRow,
  type PurchaseRow,
  type SharedTabProps,
  type TradeSummary,
} from "./types";

interface Props extends SharedTabProps {
  purchases: PurchaseRow[];
  damages: DamageRow[];
  tradeSummary: TradeSummary | null;
}

interface PurchaseDraftItem {
  productId: string;
  quantity: string;
  unitCost: string;
}

export function PurchaseTab({
  today,
  user,
  routes,
  products,
  suppliers,
  purchases,
  damages,
  tradeSummary,
  onNotify,
  onRefresh,
}: Props) {
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [expandedPurchaseId, setExpandedPurchaseId] = useState<string | null>(null);

  const [openAddPurchase, setOpenAddPurchase] = useState(false);
  const [editingPurchaseId, setEditingPurchaseId] = useState<string | null>(null);
  const [openAddDamage, setOpenAddDamage] = useState(false);

  // Multi-item Purchase form state
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? "");
  const [purchaseDate, setPurchaseDate] = useState(today);
  const [purItems, setPurItems] = useState<PurchaseDraftItem[]>([
    { productId: products[0]?.id ?? "", quantity: "50", unitCost: "22" },
  ]);
  const [purNotes, setPurNotes] = useState("");
  const [savingPur, setSavingPur] = useState(false);

  // Damage form state
  const [damageDate, setDamageDate] = useState(today);
  const [dmgRouteId, setDmgRouteId] = useState("");
  const [dmgProductId, setDmgProductId] = useState(products[0]?.id ?? "");
  const [batchRef, setBatchRef] = useState("PLANT");
  const [dmgQty, setDmgQty] = useState("1");
  const [dmgReason, setDmgReason] = useState("");
  const [savingDmg, setSavingDmg] = useState(false);

  const canPurchase = user.permissions.includes("purchases.write");
  const canRecordDamage = user.permissions.includes("deliveries.write");
  const canApproveDmg = user.permissions.includes("damages.approve");

  // Inline Manual Sheet Entry state (directly inside Product-Wise table)
  const [sheetSupplierId, setSheetSupplierId] = useState(suppliers[0]?.id ?? "");
  const [sheetNote, setSheetNote] = useState("");
  const [sheetAutoApproveDmg, setSheetAutoApproveDmg] = useState(true);
  const [sheetPurQtys, setSheetPurQtys] = useState<Record<string, string>>({});
  const [sheetPurRates, setSheetPurRates] = useState<Record<string, string>>({});
  const [sheetDmgQtys, setSheetDmgQtys] = useState<Record<string, string>>({});
  const [savingSheet, setSavingSheet] = useState(false);

  const manualPurEntries = (tradeSummary?.byProduct ?? [])
    .map((r) => {
      const qty = Number(sheetPurQtys[r.productId] || 0);
      const rateRaw = sheetPurRates[r.productId];
      const rate = rateRaw !== undefined && rateRaw !== "" ? Number(rateRaw) : 22;
      return { productId: r.productId, productCode: r.productCode, qty, rate };
    })
    .filter((x) => x.qty > 0);

  const zeroPurEntries = (tradeSummary?.byProduct ?? []).filter((r) => {
    const raw = sheetPurQtys[r.productId];
    return (
      raw !== undefined &&
      raw.trim() !== "" &&
      Number(raw) === 0 &&
      Number(r.purchaseQty) > 0
    );
  });

  const manualDmgEntries = (tradeSummary?.byProduct ?? [])
    .map((r) => ({
      productId: r.productId,
      productCode: r.productCode,
      qty: Number(sheetDmgQtys[r.productId] || 0),
    }))
    .filter((x) => x.qty > 0);

  const zeroDmgEntries = (tradeSummary?.byProduct ?? [])
    .filter((r) => {
      const raw = sheetDmgQtys[r.productId];
      return (
        raw !== undefined &&
        raw.trim() !== "" &&
        Number(raw) === 0 &&
        Number(r.damageQty) > 0
      );
    });

  const manualPurTotal = manualPurEntries.reduce((acc, x) => acc + x.qty * x.rate, 0);

  async function saveManualSheet() {
    if (
      !manualPurEntries.length &&
      !manualDmgEntries.length &&
      !zeroPurEntries.length &&
      !zeroDmgEntries.length
    ) {
      onNotify("error", "Enter at least one Purchase Qty or Damage Qty in the table");
      return;
    }
    if (manualPurEntries.length > 0 && !(sheetSupplierId || suppliers[0]?.id)) {
      onNotify("error", "Please add/select a supplier first");
      return;
    }
    setSavingSheet(true);
    const messages: string[] = [];
    try {
      // 1. Post Purchases first so Stock In Hand increases before Damage deductions
      if (manualPurEntries.length > 0 && canPurchase) {
        const res = await apiRequest<{ purchase: { docNumber: string; totalCost: string } }>(
          "/api/purchases",
          {
            method: "POST",
            body: JSON.stringify({
              supplierId: sheetSupplierId || suppliers[0]?.id,
              purchaseDate: today,
              categoryCode: "IN",
              notes: sheetNote || "Manual sheet entry",
              items: manualPurEntries.map((x) => ({
                productId: x.productId,
                quantity: String(x.qty),
                unitCost: String(x.rate),
              })),
            }),
          }
        );
        messages.push(`Purchase ${res.purchase.docNumber} (${fmtMoney(res.purchase.totalCost)})`);
      }

      // 2. Handle 0 purchase entries (zero out / reverse existing purchases)
      if (zeroPurEntries.length > 0 && canPurchase) {
        let zeroCount = 0;
        for (const zp of zeroPurEntries) {
          const matchingPur = purchases.find(
            (p) =>
              p.purchase_date === today &&
              (p.items ?? []).some((it) => it.productId === zp.productId)
          );
          if (matchingPur) {
            if ((matchingPur.items ?? []).length <= 1) {
              await apiRequest(`/api/purchases/${matchingPur.id}`, { method: "DELETE" });
            } else {
              const remaining = (matchingPur.items ?? []).filter(
                (it) => it.productId !== zp.productId
              );
              await apiRequest(`/api/purchases/${matchingPur.id}`, {
                method: "PATCH",
                body: JSON.stringify({
                  supplierId: matchingPur.supplier_id || suppliers[0]?.id,
                  purchaseDate: matchingPur.purchase_date,
                  categoryCode: "IN",
                  notes: matchingPur.notes ?? "",
                  items: remaining.map((it) => ({
                    productId: it.productId,
                    quantity: it.quantity,
                    unitCost: it.unitCost,
                  })),
                }),
              });
            }
            zeroCount += 1;
          }
        }
        if (zeroCount > 0) {
          messages.push(`${zeroCount} purchase${zeroCount > 1 ? "s" : ""} updated to 0`);
        }
      }
      setSheetPurQtys({});

      // 3. Post Damages
      if (manualDmgEntries.length > 0 && canRecordDamage) {
        let dmgCount = 0;
        for (const d of manualDmgEntries) {
          await apiRequest("/api/damages", {
            method: "POST",
            body: JSON.stringify({
              damageDate: today,
              productId: d.productId,
              batchRef: "MANUAL",
              quantity: String(d.qty),
              reason: sheetNote || "Manual sheet damage entry",
              autoApprove: canApproveDmg && sheetAutoApproveDmg,
            }),
          });
          dmgCount += 1;
        }
        messages.push(
          `${dmgCount} damage row${dmgCount > 1 ? "s" : ""} ${
            canApproveDmg && sheetAutoApproveDmg ? "approved & deducted" : "recorded"
          }`
        );
      }

      // 4. Handle 0 damage entries (cancel existing damages)
      if (zeroDmgEntries.length > 0 && canRecordDamage) {
        let zeroDmgCount = 0;
        for (const zd of zeroDmgEntries) {
          const matchingDmg = damages.find(
            (d) =>
              d.damage_date === today &&
              products.find((p) => p.id === zd.productId)?.code === d.product_code
          );
          if (matchingDmg) {
            await apiRequest(`/api/damages/${matchingDmg.id}`, { method: "DELETE" });
            zeroDmgCount += 1;
          }
        }
        if (zeroDmgCount > 0) {
          messages.push(`${zeroDmgCount} damage entry(s) updated to 0`);
        }
      }
      setSheetDmgQtys({});

      setSheetNote("");
      onNotify("success", messages.join(" • "));
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Manual sheet save failed");
    } finally {
      setSavingSheet(false);
    }
  }

  const filteredProductRows = (tradeSummary?.byProduct ?? []).filter(
    (r) => !selectedProductId || r.productId === selectedProductId
  );

  async function applyPurchaseRow(rowIdx: number) {
    const row = filteredProductRows[rowIdx];
    if (!row) return;

    const purQtyRaw = sheetPurQtys[row.productId];
    const dmgQtyRaw = sheetDmgQtys[row.productId];
    const purIsExplicitZero =
      purQtyRaw !== undefined && purQtyRaw.trim() !== "" && Number(purQtyRaw) === 0;
    const dmgIsExplicitZero =
      dmgQtyRaw !== undefined && dmgQtyRaw.trim() !== "" && Number(dmgQtyRaw) === 0;

    const purQty = Number(purQtyRaw || 0);
    const rateRaw = sheetPurRates[row.productId];
    const rate = rateRaw !== undefined && rateRaw !== "" ? Number(rateRaw) : 22;
    const dmgQty = Number(dmgQtyRaw || 0);

    const supplierId = sheetSupplierId || suppliers[0]?.id;
    const hasExistingPur = Number(row.purchaseQty) > 0;
    const hasExistingDmg = Number(row.damageQty) > 0;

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

    const purNoAction =
      (purQtyRaw === undefined || purQtyRaw.trim() === "") || (purIsExplicitZero && !hasExistingPur);
    const dmgNoAction =
      (dmgQtyRaw === undefined || dmgQtyRaw.trim() === "") || (dmgIsExplicitZero && !hasExistingDmg);

    if (purNoAction && dmgNoAction) {
      setSheetPurQtys((prev) => {
        const next = { ...prev };
        delete next[row.productId];
        return next;
      });
      setSheetDmgQtys((prev) => {
        const next = { ...prev };
        delete next[row.productId];
        return next;
      });
      advanceToNextRow();
      return;
    }

    if (purQty > 0 && !supplierId) {
      onNotify("error", "Please add/select a supplier first");
      return;
    }

    setSavingSheet(true);
    try {
      const messages: string[] = [];

      // 1. Handle Purchase: Add (> 0) or Reset to 0 (explicit 0 when existing > 0)
      if (purQty > 0 && canPurchase) {
        const res = await apiRequest<{ purchase: { docNumber: string; totalCost: string } }>(
          "/api/purchases",
          {
            method: "POST",
            body: JSON.stringify({
              supplierId,
              purchaseDate: today,
              categoryCode: "IN",
              notes: sheetNote || `Manual purchase - ${row.productCode}`,
              items: [
                {
                  productId: row.productId,
                  quantity: String(purQty),
                  unitCost: String(rate),
                },
              ],
            }),
          }
        );
        messages.push(
          `${row.productCode}: +${purQty} Pur (${fmtMoney(res.purchase.totalCost)})`
        );
      } else if (purIsExplicitZero && hasExistingPur && canPurchase) {
        const matchingPur = purchases.find(
          (p) =>
            p.purchase_date === today &&
            (p.items ?? []).some((it) => it.productId === row.productId)
        );
        if (matchingPur) {
          if ((matchingPur.items ?? []).length <= 1) {
            await apiRequest(`/api/purchases/${matchingPur.id}`, { method: "DELETE" });
          } else {
            const updatedItems = (matchingPur.items ?? []).filter(
              (it) => it.productId !== row.productId
            );
            await apiRequest(`/api/purchases/${matchingPur.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                supplierId: matchingPur.supplier_id || supplierId,
                purchaseDate: matchingPur.purchase_date,
                categoryCode: "IN",
                notes: matchingPur.notes ?? "",
                items: updatedItems.map((it) => ({
                  productId: it.productId,
                  quantity: it.quantity,
                  unitCost: it.unitCost,
                })),
              }),
            });
          }
          messages.push(`${row.productCode}: Purchase updated to 0`);
        }
      }

      // 2. Handle Damage: Add (> 0) or Reset to 0 (explicit 0 when existing > 0)
      if (dmgQty > 0 && canRecordDamage) {
        await apiRequest("/api/damages", {
          method: "POST",
          body: JSON.stringify({
            productId: row.productId,
            damageDate: today,
            quantity: String(dmgQty),
            batchRef: "MANUAL",
            reason: sheetNote || `Manual damage - ${row.productCode}`,
            autoApprove: canApproveDmg && sheetAutoApproveDmg,
          }),
        });
        messages.push(`${row.productCode}: −${dmgQty} Dmg`);
      } else if (dmgIsExplicitZero && hasExistingDmg && canRecordDamage) {
        const matchingDmg = damages.find(
          (d) =>
            d.damage_date === today &&
            products.find((p) => p.id === row.productId)?.code === d.product_code
        );
        if (matchingDmg) {
          await apiRequest(`/api/damages/${matchingDmg.id}`, { method: "DELETE" });
          messages.push(`${row.productCode}: Damage updated to 0`);
        }
      }

      // Clear this specific row's draft inputs
      setSheetPurQtys((prev) => {
        const next = { ...prev };
        delete next[row.productId];
        return next;
      });
      setSheetPurRates((prev) => {
        const next = { ...prev };
        delete next[row.productId];
        return next;
      });
      setSheetDmgQtys((prev) => {
        const next = { ...prev };
        delete next[row.productId];
        return next;
      });

      if (messages.length > 0) {
        onNotify("success", messages.join(" • ") + " applied!");
        await onRefresh();
      }

      advanceToNextRow();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Row apply failed");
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
    onApplyRow: applyPurchaseRow,
    onApplyAll: saveManualSheet,
    hasEntries:
      manualPurEntries.length > 0 ||
      manualDmgEntries.length > 0 ||
      zeroPurEntries.length > 0 ||
      zeroDmgEntries.length > 0,
    isSaving: savingSheet,
    onEmpty: () =>
      onNotify("error", "Enter at least one Purchase Qty or Damage Qty before applying"),
  });

  const filteredPurchases = purchases.filter(
    (p) =>
      !selectedProductId ||
      (p.items ?? []).some((it) => it.productId === selectedProductId)
  );

  const filteredDamages = damages.filter(
    (d) =>
      !selectedProductId ||
      products.find((p) => p.id === selectedProductId)?.code === d.product_code
  );

  const todayPurchases = purchases.filter((p) => p.purchase_date === today);
  const todayPurTotal = todayPurchases.reduce(
    (acc, p) => acc + (Number(p.total_amount) || 0),
    0
  );

  function addPurchaseRow() {
    const usedIds = new Set(purItems.map((i) => i.productId));
    const nextProd = products.find((p) => !usedIds.has(p.id)) ?? products[0];
    setPurItems((prev) => [
      ...prev,
      { productId: nextProd?.id ?? "", quantity: "10", unitCost: "20" },
    ]);
  }

  function updatePurchaseRow(idx: number, patch: Partial<PurchaseDraftItem>) {
    setPurItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  function removePurchaseRow(idx: number) {
    setPurItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  }

  const grandTotalNum = purItems.reduce((sum, item) => {
    const q = Number(item.quantity) || 0;
    const c = Number(item.unitCost) || 0;
    return sum + q * c;
  }, 0);

  async function submitPurchase(e: React.FormEvent) {
    e.preventDefault();
    setSavingPur(true);
    try {
      const payload = {
        supplierId,
        purchaseDate,
        categoryCode: "IN",
        notes: purNotes,
        items: purItems,
      };
      const res = editingPurchaseId
        ? await apiRequest<{ purchase: { docNumber: string; totalAmount: string } }>(
            `/api/purchases/${editingPurchaseId}`,
            { method: "PATCH", body: JSON.stringify(payload) }
          )
        : await apiRequest<{ purchase: { docNumber: string; totalAmount: string } }>(
            "/api/purchases",
            { method: "POST", body: JSON.stringify(payload) }
          );
      onNotify(
        "success",
        `Purchase ${res.purchase.docNumber} ${editingPurchaseId ? "updated" : "saved"} (${fmtMoney(res.purchase.totalAmount)})`
      );
      setPurNotes("");
      setEditingPurchaseId(null);
      setPurItems([{ productId: products[0]?.id ?? "", quantity: "50", unitCost: "22" }]);
      setOpenAddPurchase(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Purchase failed");
    } finally {
      setSavingPur(false);
    }
  }

  function startEditPurchase(p: PurchaseRow) {
    setEditingPurchaseId(p.id);
    setSupplierId(p.supplier_id ?? suppliers[0]?.id ?? "");
    setPurchaseDate(p.purchase_date);
    setPurNotes(p.notes ?? "");
    setPurItems(
      (p.items ?? []).length
        ? (p.items ?? []).map((it) => ({
            productId: it.productId,
            quantity: fmtQty(it.quantity),
            unitCost: String(Number(it.unitCost) || 0),
          }))
        : [{ productId: products[0]?.id ?? "", quantity: "50", unitCost: "22" }]
    );
    setOpenAddPurchase(true);
  }

  function startEditForProduct(productId: string) {
    const matchingPur =
      purchases.find(
        (p) =>
          p.purchase_date === today &&
          (p.items ?? []).some((it) => it.productId === productId)
      ) ||
      purchases.find((p) =>
        (p.items ?? []).some((it) => it.productId === productId)
      );

    if (matchingPur) {
      startEditPurchase(matchingPur);
    } else {
      onNotify("error", "No purchase record found for this product to edit");
    }
  }

  async function deletePurchase(p: PurchaseRow) {
    if (!window.confirm(`Reverse / delete purchase ${p.doc_number}?`)) return;
    try {
      await apiRequest(`/api/purchases/${p.id}`, { method: "DELETE" });
      onNotify("success", `Purchase ${p.doc_number} reversed`);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete failed");
    }
  }

  async function deleteDamage(id: string) {
    if (!window.confirm("Delete / cancel this damage entry?")) return;
    try {
      await apiRequest(`/api/damages/${id}`, { method: "DELETE" });
      onNotify("success", "Damage entry cancelled");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete damage failed");
    }
  }

  async function submitDamage(e: React.FormEvent) {
    e.preventDefault();
    setSavingDmg(true);
    try {
      const res = await apiRequest<{ damage: { docNumber: string } }>("/api/damages", {
        method: "POST",
        body: JSON.stringify({
          damageDate,
          routeId: dmgRouteId || undefined,
          productId: dmgProductId,
          batchRef,
          quantity: dmgQty,
          reason: dmgReason,
        }),
      });
      onNotify("success", `Damage ${res.damage.docNumber} recorded`);
      setDmgReason("");
      setOpenAddDamage(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Damage entry failed");
    } finally {
      setSavingDmg(false);
    }
  }

  async function approveDamage(id: string) {
    try {
      await apiRequest(`/api/damages/${id}/approve`, { method: "POST", body: "{}" });
      onNotify("success", "Damage approved & deducted from stock");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Damage approval failed");
    }
  }

  const displayTotals =
    selectedProductId && filteredProductRows[0]
      ? filteredProductRows[0]
      : tradeSummary?.totals;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">
              Filter by Product (Dropdown)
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
          {tradeSummary && (
            <div className="text-xs text-slate-500">
              Period: <span className="font-mono">{tradeSummary.period.fromDate}</span> to{" "}
              <span className="font-mono">{tradeSummary.period.toDate}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {canPurchase && (
            <button
              type="button"
              onClick={() => {
                setEditingPurchaseId(null);
                setPurchaseDate(today);
                setPurItems([
                  {
                    productId: selectedProductId || products[0]?.id || "",
                    quantity: "50",
                    unitCost: "22",
                  },
                ]);
                setOpenAddPurchase(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Purchase (Multi-Item)
            </button>
          )}
          {canRecordDamage && (
            <button
              type="button"
              onClick={() => {
                setDamageDate(today);
                if (selectedProductId) setDmgProductId(selectedProductId);
                setOpenAddDamage(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Add Damage
            </button>
          )}
        </div>
      </div>

      {/* Purchase & Damage Summary Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Purchase Amount</p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-700">
            {fmtMoney(displayTotals?.purchaseAmount)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
            Qty: {fmtQty(displayTotals?.purchaseQty)}
          </p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Damage (Out of Purchase)</p>
          <p className="mt-1 font-mono text-xl font-bold text-rose-700">
            {fmtQty(displayTotals?.damageQty)} units
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
            Approved Loss: {fmtMoney(displayTotals?.damageLoss)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Sales (From Stock)</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900">
            {fmtMoney(displayTotals?.salesAmount)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
            Qty: {fmtQty(displayTotals?.salesQty)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Stock In Hand (After Sales & Damage)</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900">
            {fmtQty(displayTotals?.inHandQty)} units
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Purchase adds directly to Stock; Sales deducts to In Hand
          </p>
        </div>
      </div>

      {/* Product-wise Purchase vs Damage Table with Inline Manual Sheet Entry */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Product-Wise Purchase, Damage, Sales & Remaining Stock In Hand
            </h2>
            <p className="text-[11px] text-slate-500">
              Type Purchase Qty / Rate or Damage Qty directly on any row below for Date: <span className="font-mono font-semibold text-slate-700">{today}</span>
            </p>
          </div>
        </div>

        {(canPurchase || canRecordDamage) && (
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
            <div className="flex flex-wrap items-end gap-2.5">
              {canPurchase && (
                <label className="text-[11px] font-medium text-slate-700">
                  Supplier
                  <select
                    value={sheetSupplierId}
                    onChange={(e) => setSheetSupplierId(e.target.value)}
                    className="mt-0.5 block rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="text-[11px] font-medium text-slate-700">
                Note / Damage Reason
                <input
                  ref={manualNoteInputRef}
                  onKeyDown={handleManualNoteKeyDown}
                  value={sheetNote}
                  onChange={(e) => setSheetNote(e.target.value)}
                  placeholder="Optional note or damage reason"
                  className="mt-0.5 block w-52 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </label>
              {canApproveDmg && (
                <label className="flex items-center gap-1.5 pb-1.5 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={sheetAutoApproveDmg}
                    onChange={(e) => setSheetAutoApproveDmg(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  Auto-approve Damage
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(manualPurEntries.length > 0 || manualDmgEntries.length > 0) && (
                <span className="rounded-lg bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700 shadow-xs">
                  +{manualPurEntries.reduce((a, b) => a + b.qty, 0)} Pur (₹{Math.round(manualPurTotal)}) • −
                  {manualDmgEntries.reduce((a, b) => a + b.qty, 0)} Dmg
                </span>
              )}
              <button
                ref={manualSaveBtnRef}
                onKeyDown={handleManualSaveBtnKeyDown}
                type="button"
                disabled={
                  savingSheet ||
                  (!manualPurEntries.length &&
                    !manualDmgEntries.length &&
                    !zeroPurEntries.length &&
                    !zeroDmgEntries.length)
                }
                onClick={() => void saveManualSheet()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                {savingSheet ? "Saving..." : "Save Manual Sheet"}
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
                <th className="py-2 pr-3 text-right">Purchase Qty (IN)</th>
                <th className="py-2 pr-3 text-right">Purchase ₹</th>
                {canPurchase && (
                  <>
                    <th className="py-2 pr-2 text-right text-emerald-700">+ Add Pur Qty</th>
                    <th className="py-2 pr-2 text-right text-emerald-700">Rate ₹</th>
                  </>
                )}
                <th className="py-2 pr-3 text-right">Damage Qty</th>
                {canRecordDamage && (
                  <th className="py-2 pr-2 text-right text-rose-700">− Add Dmg Qty</th>
                )}
                <th className="py-2 pr-3 text-right">Sales Qty</th>
                <th className="py-2 text-right">In Hand Stock</th>
              </tr>
            </thead>
            <tbody>
              {filteredProductRows.map((row, idx) => {
                const addPur = Number(sheetPurQtys[row.productId] || 0);
                const addDmg = Number(sheetDmgQtys[row.productId] || 0);
                const projected =
                  (Number(row.inHandQty) || 0) +
                  addPur -
                  (canApproveDmg && sheetAutoApproveDmg ? addDmg : 0);
                return (
                  <tr key={row.productId} className="border-b border-slate-100 last:border-none hover:bg-slate-50/60">
                    <td className="py-2 pr-3 font-medium text-slate-900">
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                          <Package className="h-3.5 w-3.5" />
                        </span>
                        <span className="font-mono text-xs font-semibold text-slate-700">
                          {row.productCode}
                        </span>
                        <span className="font-semibold text-slate-900">{row.productName}</span>
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-right font-mono">
                      {canPurchase && Number(row.purchaseQty) > 0 ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <span>{fmtQty(row.purchaseQty)}</span>
                          <button
                            type="button"
                            onClick={() => startEditForProduct(row.productId)}
                            className="inline-flex items-center gap-0.5 rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 shadow-2xs transition hover:bg-emerald-100 hover:text-emerald-800"
                            title={`Re-edit purchase for ${row.productCode}`}
                          >
                            <Pencil className="h-2.5 w-2.5" /> Edit
                          </button>
                        </div>
                      ) : (
                        fmtQty(row.purchaseQty)
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono font-semibold text-emerald-700">
                      {fmtMoney(row.purchaseAmount)}
                    </td>
                    {canPurchase && (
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
                            aria-label={`${row.productCode} add purchase qty`}
                            value={sheetPurQtys[row.productId] ?? ""}
                            onChange={(e) =>
                              setSheetPurQtys((prev) => ({ ...prev, [row.productId]: e.target.value }))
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
                            placeholder="22"
                            aria-label={`${row.productCode} purchase rate`}
                            value={sheetPurRates[row.productId] ?? ""}
                            onChange={(e) =>
                              setSheetPurRates((prev) => ({ ...prev, [row.productId]: e.target.value }))
                            }
                            onFocus={handleManualInputFocus}
                            onKeyDown={(e) => handleManualInputKeyDown(e, idx, 1)}
                            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                      </>
                    )}
                    <td className="py-2 pr-3 text-right font-mono text-rose-700">
                      {fmtQty(row.damageQty)}
                    </td>
                    {canRecordDamage && (
                      <td className="py-1.5 pr-2 text-right">
                        <input
                          data-manual-input="true"
                          data-row-idx={idx}
                          data-col-idx={canPurchase ? 2 : 0}
                          type="number"
                          min="0"
                          step="1"
                          placeholder="0"
                          aria-label={`${row.productCode} add damage qty`}
                          value={sheetDmgQtys[row.productId] ?? ""}
                          onChange={(e) =>
                            setSheetDmgQtys((prev) => ({ ...prev, [row.productId]: e.target.value }))
                          }
                          onFocus={handleManualInputFocus}
                          onKeyDown={(e) =>
                            handleManualInputKeyDown(e, idx, canPurchase ? 2 : 0)
                          }
                          className="w-20 rounded-lg border border-rose-300 bg-rose-50/40 px-2 py-1 text-right font-mono text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
                        />
                      </td>
                    )}
                    <td className="py-2 pr-3 text-right font-mono text-slate-700">
                      {fmtQty(row.salesQty)}
                    </td>
                    <td className="py-2 text-right font-mono font-bold text-emerald-700">
                      {fmtQty(row.inHandQty)}
                      {(addPur > 0 || addDmg > 0) && (
                        <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-900">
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

      {/* Today's Added Purchases (Quick Re-edit) */}
      {todayPurchases.length > 0 && (
        <section className="rounded-2xl border border-emerald-200/80 bg-gradient-to-r from-emerald-50/70 via-white to-emerald-50/40 p-3.5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 pb-2">
            <div className="flex items-center gap-2">
              <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <h3 className="text-xs font-semibold text-emerald-950">
                Today&apos;s Purchases ({todayPurchases.length}{" "}
                {todayPurchases.length === 1 ? "entry" : "entries"})
              </h3>
              <span className="text-[11px] text-slate-500">Click &quot;Edit&quot; to change any entry</span>
            </div>
            <div className="text-xs font-medium text-emerald-900">
              Total Today:{" "}
              <span className="font-mono font-bold text-emerald-700">
                {fmtMoney(todayPurTotal)}
              </span>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-2">
            {todayPurchases.map((p) => {
              const itemSummary = (p.items ?? [])
                .map((it) => `${fmtQty(it.quantity)}× ${it.productCode || it.productName}`)
                .join(", ");
              return (
                <div
                  key={p.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-xs shadow-2xs hover:border-emerald-300 transition"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 font-medium">
                      <span className="font-mono font-semibold text-slate-900">{p.doc_number}</span>
                      <span className="text-slate-400">•</span>
                      <span className="text-slate-700">{p.supplier_name}</span>
                      <span className="text-slate-400">•</span>
                      <span className="font-mono font-bold text-emerald-700">
                        {fmtMoney(p.total_amount)}
                      </span>
                    </div>
                    {itemSummary && (
                      <div className="text-[11px] text-slate-500 font-mono">
                        {itemSummary}
                      </div>
                    )}
                  </div>
                  {canPurchase && (
                    <div className="ml-1 flex items-center gap-1 border-l border-slate-200 pl-2">
                      <button
                        type="button"
                        onClick={() => startEditPurchase(p)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition shadow-2xs"
                        title={`Re-edit ${p.doc_number}`}
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void deletePurchase(p)}
                        className="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100 transition shadow-2xs"
                        title={`Reverse / delete ${p.doc_number}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Clickable Purchases & Damages Lists */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">
            Purchases Register (Click Row for Items)
          </h3>
          {filteredPurchases.length === 0 ? (
            <p className="text-xs text-slate-500">No purchases found.</p>
          ) : (
            <div className="space-y-1.5">
              {filteredPurchases.map((p) => {
                const isOpen = expandedPurchaseId === p.id;
                return (
                  <div key={p.id} className="rounded-xl border border-slate-100">
                    <div className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50">
                      <button
                        type="button"
                        onClick={() => setExpandedPurchaseId(isOpen ? null : p.id)}
                        className="flex flex-1 items-center gap-2 text-left"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="font-mono font-semibold">{p.doc_number}</span>
                        <span className="text-slate-600 truncate">{p.supplier_name}</span>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-slate-500">{p.purchase_date}</span>
                        <span className="font-mono font-bold text-emerald-700">
                          {fmtMoney(p.total_amount)}
                        </span>
                        {canPurchase && (
                          <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                startEditPurchase(p);
                              }}
                              className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 shadow-2xs hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                              title="Edit purchase"
                            >
                              <Pencil className="h-2.5 w-2.5" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void deletePurchase(p);
                              }}
                              className="inline-flex items-center rounded border border-rose-200 bg-rose-50 p-0.5 text-rose-700 shadow-2xs hover:bg-rose-100"
                              title="Delete purchase"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    {isOpen && (
                      <div className="border-t border-slate-100 bg-slate-50 px-3 py-2 text-xs space-y-2">
                        {(p.items ?? []).map((it) => (
                          <div key={it.id} className="flex justify-between py-0.5">
                            <span>
                              {it.productCode} — {it.productName} ({fmtQty(it.quantity)} ×{" "}
                              {fmtMoney(it.unitCost)})
                            </span>
                            <span className="font-mono font-semibold">{fmtMoney(it.lineTotal)}</span>
                          </div>
                        ))}
                        {canPurchase && (
                          <div className="flex justify-end gap-2 border-t border-slate-200 pt-1.5">
                            <button
                              type="button"
                              onClick={() => startEditPurchase(p)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void deletePurchase(p)}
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

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Damages from Purchase / Stock</h3>
          {filteredDamages.length === 0 ? (
            <p className="text-xs text-slate-500">No damages recorded.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              {filteredDamages.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2"
                >
                  <div>
                    <span className="font-mono font-semibold">{d.doc_number}</span>{" "}
                    <span className="font-medium">{d.product_name}</span> ({fmtQty(d.quantity)})
                    <p className="text-[11px] text-slate-500">
                      {d.damage_date} • {d.reason}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px]">
                      {d.status}
                    </span>
                    {d.status === "PENDING" && canApproveDmg && (
                      <button
                        type="button"
                        onClick={() => void approveDamage(d.id)}
                        className="rounded bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                      >
                        Approve
                      </button>
                    )}
                    {canApproveDmg && (
                      <button
                        type="button"
                        onClick={() => void deleteDamage(d.id)}
                        className="rounded border border-rose-200 p-1 text-rose-700 hover:bg-rose-50"
                        title="Delete Damage"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Click-to-Open Modal: Multi-Item Purchase */}
      <ClickOpenModal
        open={openAddPurchase}
        title={editingPurchaseId ? "Edit Purchase Entry" : "Add Purchase Entry (Multiple Items)"}
        onClose={() => {
          setEditingPurchaseId(null);
          setOpenAddPurchase(false);
        }}
      >
        <form onSubmit={submitPurchase} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Supplier</label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Purchase Date</label>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Purchase Items ({purItems.length})
              </span>
              <button
                type="button"
                onClick={addPurchaseRow}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3 w-3" />
                Add Another Product
              </button>
            </div>

            {purItems.map((row, idx) => {
              const lineTotal = (Number(row.quantity) || 0) * (Number(row.unitCost) || 0);
              return (
                <div
                  key={idx}
                  className="grid grid-cols-12 items-end gap-2 rounded-lg bg-white p-2 ring-1 ring-slate-200"
                >
                  <div className="col-span-5">
                    <label className="mb-0.5 block text-[10px] font-medium text-slate-500">
                      Product
                    </label>
                    <select
                      value={row.productId}
                      onChange={(e) => updatePurchaseRow(idx, { productId: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-3">
                    <label className="mb-0.5 block text-[10px] font-medium text-slate-500">
                      Qty
                    </label>
                    <input
                      type="text"
                      value={row.quantity}
                      onChange={(e) => updatePurchaseRow(idx, { quantity: e.target.value })}
                      required
                      className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="mb-0.5 block text-[10px] font-medium text-slate-500">
                      Rate ₹
                    </label>
                    <input
                      type="text"
                      value={row.unitCost}
                      onChange={(e) => updatePurchaseRow(idx, { unitCost: e.target.value })}
                      required
                      className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="col-span-1 flex justify-end pb-1">
                    {purItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removePurchaseRow(idx)}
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
              <span className="font-mono text-emerald-700">{fmtMoney(grandTotalNum)}</span>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Notes</label>
            <input
              type="text"
              value={purNotes}
              onChange={(e) => setPurNotes(e.target.value)}
              placeholder="Optional note"
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={savingPur}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {savingPur
              ? "Saving..."
              : editingPurchaseId
              ? `Update Purchase (${fmtMoney(grandTotalNum)})`
              : `Confirm Purchase (${fmtMoney(grandTotalNum)})`}
          </button>
        </form>
      </ClickOpenModal>

      {/* Click-to-Open Modal: Add Damage */}
      <ClickOpenModal
        open={openAddDamage}
        title="Record Damage Entry"
        onClose={() => setOpenAddDamage(false)}
      >
        <form onSubmit={submitDamage} className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Damage Date</label>
            <input
              type="date"
              value={damageDate}
              onChange={(e) => setDamageDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Route / Location</label>
            <select
              value={dmgRouteId}
              onChange={(e) => setDmgRouteId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="">Warehouse / Plant</option>
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Product (Dropdown)</label>
            <select
              value={dmgProductId}
              onChange={(e) => setDmgProductId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Quantity</label>
            <input
              type="text"
              value={dmgQty}
              onChange={(e) => setDmgQty(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Batch Ref</label>
            <input
              type="text"
              value={batchRef}
              onChange={(e) => setBatchRef(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Reason</label>
            <input
              type="text"
              value={dmgReason}
              onChange={(e) => setDmgReason(e.target.value)}
              placeholder="e.g., Packet leak / spoiled"
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={savingDmg}
              className="w-full rounded-lg bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {savingDmg ? "Recording..." : "Save Damage Entry"}
            </button>
          </div>
        </form>
      </ClickOpenModal>
    </div>
  );
}
