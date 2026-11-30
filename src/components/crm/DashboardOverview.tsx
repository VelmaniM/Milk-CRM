"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarRange,
  FileSpreadsheet,
  IndianRupee,
  Package,
  Plus,
  Receipt,
  RotateCcw,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
  Users,
} from "lucide-react";
import { ClickOpenModal } from "@/components/console/ClickOpenPanel";
import { apiRequest, fmtMoney, fmtQty } from "@/components/console/types";
import { useCrm } from "./CrmProvider";

export function DashboardOverview() {
  const crm = useCrm();
  const router = useRouter();
  const user = crm.user;
  const today = crm.activeEntryDate;

  const [openModal, setOpenModal] = useState<
    null | "purchase" | "sale" | "damage" | "return" | "stock" | "customer" | "expense"
  >(null);
  const [busy, setBusy] = useState(false);

  // Quick Purchase Draft
  const [supplierId, setSupplierId] = useState(crm.suppliers[0]?.id ?? "");
  const [purItems, setPurItems] = useState([
    { productId: crm.products[0]?.id ?? "", quantity: "50", unitCost: "22" },
  ]);

  // Quick Sale Draft
  const [customerId, setCustomerId] = useState(crm.customers[0]?.id ?? "");
  const [paymentMode, setPaymentMode] = useState<"CASH" | "GPAY" | "CREDIT">("CASH");
  const [saleItems, setSaleItems] = useState([
    {
      productId: crm.products[0]?.id ?? "",
      quantity: "10",
      unitPrice: fmtQty(crm.products[0]?.currentRate ?? "26"),
    },
  ]);

  // Quick Damage Draft
  const [dmgProductId, setDmgProductId] = useState(crm.products[0]?.id ?? "");
  const [dmgRouteId, setDmgRouteId] = useState("");
  const [dmgQty, setDmgQty] = useState("1");
  const [dmgReason, setDmgReason] = useState("");

  // Quick Return Draft
  const [retProductId, setRetProductId] = useState(crm.products[0]?.id ?? "");
  const [retRouteId, setRetRouteId] = useState(crm.routes[0]?.id ?? "");
  const [retQty, setRetQty] = useState("2");
  const [retReason, setRetReason] = useState("");

  // Quick Stock Draft
  const [stkProductId, setStkProductId] = useState(crm.products[0]?.id ?? "");
  const [stkCategory, setStkCategory] = useState("IN");
  const [stkMode, setStkMode] = useState<"ADD" | "LESS">("ADD");
  const [stkQty, setStkQty] = useState("10");
  const [stkReason, setStkReason] = useState("");

  // Quick Customer Draft
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custType, setCustType] = useState<"MONTHLY_SUBSCRIBER" | "SHOP" | "WALK_IN">(
    "MONTHLY_SUBSCRIBER"
  );
  const [custRouteId, setCustRouteId] = useState(crm.routes[0]?.id ?? "");
  const [custAddress, setCustAddress] = useState("");
  const [custOpening, setCustOpening] = useState("0");

  // Quick Expense Draft
  const [expCategory, setExpCategory] = useState("FUEL");
  const [expAmount, setExpAmount] = useState("");
  const [expPayMode, setExpPayMode] = useState<"CASH" | "GPAY">("CASH");
  const [expNotes, setExpNotes] = useState("");

  const canPurchase = user?.permissions.includes("purchases.write") ?? true;
  const canSale = user?.permissions.includes("sales.write") ?? true;
  const canWriteInv = user?.permissions.includes("inventory.write") ?? true;
  const canWriteDel = user?.permissions.includes("deliveries.write") ?? true;
  const canWriteMasters = user?.permissions.includes("masters.write") ?? true;

  // Submit Handlers
  async function submitPurchase(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ purchase: { docNumber: string; totalAmount: string } }>(
        "/api/purchases",
        {
          method: "POST",
          body: JSON.stringify({
            supplierId: supplierId || crm.suppliers[0]?.id,
            purchaseDate: today,
            categoryCode: "IN",
            items: purItems,
          }),
        }
      );
      crm.notify(
        "success",
        `Purchase ${res.purchase.docNumber} saved (${fmtMoney(res.purchase.totalAmount)})`
      );
      setOpenModal(null);
      await crm.refreshAll();
    } catch (err) {
      crm.notify("error", err instanceof Error ? err.message : "Purchase failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitSale(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ sale: { docNumber: string; totalAmount: string } }>(
        "/api/sales",
        {
          method: "POST",
          body: JSON.stringify({
            saleDate: today,
            customerId: customerId || undefined,
            paymentMode,
            items: saleItems,
          }),
        }
      );
      crm.notify(
        "success",
        `Sale ${res.sale.docNumber} saved (${paymentMode} • ${fmtMoney(res.sale.totalAmount)})`
      );
      setOpenModal(null);
      await crm.refreshAll();
    } catch (err) {
      crm.notify("error", err instanceof Error ? err.message : "Sale failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitDamage(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ damage: { docNumber: string } }>("/api/damages", {
        method: "POST",
        body: JSON.stringify({
          damageDate: today,
          routeId: dmgRouteId || undefined,
          productId: dmgProductId || crm.products[0]?.id,
          batchRef: "DEFAULT",
          quantity: dmgQty,
          reason: dmgReason,
        }),
      });
      crm.notify("success", `Damage ${res.damage.docNumber} recorded`);
      setDmgReason("");
      setOpenModal(null);
      await crm.refreshAll();
    } catch (err) {
      crm.notify("error", err instanceof Error ? err.message : "Damage failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitReturn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ returnRecord: { docNumber: string } }>("/api/returns", {
        method: "POST",
        body: JSON.stringify({
          returnDate: today,
          routeId: retRouteId || undefined,
          reason: retReason,
          items: [{ productId: retProductId || crm.products[0]?.id, quantity: retQty }],
        }),
      });
      crm.notify("success", `Return ${res.returnRecord.docNumber} recorded`);
      setRetReason("");
      setOpenModal(null);
      await crm.refreshAll();
    } catch (err) {
      crm.notify("error", err instanceof Error ? err.message : "Return failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitStock(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const signed = stkMode === "LESS" ? `-${stkQty.replace(/^-/, "")}` : stkQty.replace(/^-/, "");
      await apiRequest("/api/inventory/movements", {
        method: "POST",
        body: JSON.stringify({
          productId: stkProductId || crm.products[0]?.id,
          categoryCode: stkCategory,
          movementType: "MANUAL_ADJUSTMENT",
          quantityDelta: signed,
          movementDate: today,
          reason: stkReason || `${stkCategory} ${stkMode}`,
        }),
      });
      crm.notify("success", `Stock ${stkMode} ${stkQty} (${stkCategory}) saved`);
      setStkReason("");
      setOpenModal(null);
      await crm.refreshAll();
    } catch (err) {
      crm.notify("error", err instanceof Error ? err.message : "Stock update failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitCustomer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest("/api/customers", {
        method: "POST",
        body: JSON.stringify({
          name: custName,
          phone: custPhone,
          customerType: custType,
          routeId: custRouteId || undefined,
          address: custAddress,
          openingBalance: custOpening,
        }),
      });
      crm.notify("success", `Customer "${custName}" added`);
      setCustName("");
      setCustPhone("");
      setCustAddress("");
      setCustOpening("0");
      setOpenModal(null);
      await crm.refreshAll();
    } catch (err) {
      crm.notify("error", err instanceof Error ? err.message : "Customer creation failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest("/api/expenses", {
        method: "POST",
        body: JSON.stringify({
          expenseDate: today,
          categoryCode: expCategory,
          amount: expAmount,
          paymentMode: expPayMode,
          notes: expNotes,
        }),
      });
      crm.notify("success", `Expense of ₹${expAmount} saved`);
      setExpAmount("");
      setExpNotes("");
      setOpenModal(null);
      await crm.refreshAll();
    } catch (err) {
      crm.notify("error", err instanceof Error ? err.message : "Expense creation failed");
    } finally {
      setBusy(false);
    }
  }

  // 10 Navigation Modules (Clean Icon + Name Only)
  const modules = [
    {
      label: "Purchase",
      href: "/purchases",
      icon: ShoppingBag,
      color: "text-emerald-600 bg-emerald-50 group-hover:bg-emerald-600 group-hover:text-white border-emerald-100",
    },
    {
      label: "Sales",
      href: "/sales",
      icon: ShoppingCart,
      color: "text-blue-600 bg-blue-50 group-hover:bg-blue-600 group-hover:text-white border-blue-100",
    },
    {
      label: "Stock & In Hand",
      href: "/stock",
      icon: Package,
      color: "text-indigo-600 bg-indigo-50 group-hover:bg-indigo-600 group-hover:text-white border-indigo-100",
    },
    {
      label: "Expenses",
      href: "/expenses",
      icon: Receipt,
      color: "text-rose-600 bg-rose-50 group-hover:bg-rose-600 group-hover:text-white border-rose-100",
    },
    {
      label: "Customers",
      href: "/customers",
      icon: Users,
      color: "text-amber-600 bg-amber-50 group-hover:bg-amber-600 group-hover:text-white border-amber-100",
    },
    {
      label: "Delivery & Billing",
      href: "/deliveries",
      icon: Truck,
      color: "text-cyan-600 bg-cyan-50 group-hover:bg-cyan-600 group-hover:text-white border-cyan-100",
    },
    {
      label: "Damage & Return",
      href: "/returns-damages",
      icon: AlertTriangle,
      color: "text-orange-600 bg-orange-50 group-hover:bg-orange-600 group-hover:text-white border-orange-100",
    },
    {
      label: "Day & Month Ledger",
      href: "/ledger",
      icon: CalendarRange,
      color: "text-violet-600 bg-violet-50 group-hover:bg-violet-600 group-hover:text-white border-violet-100",
    },
    {
      label: "Cash & P&L",
      href: "/cash-pnl",
      icon: IndianRupee,
      color: "text-teal-600 bg-teal-50 group-hover:bg-teal-600 group-hover:text-white border-teal-100",
    },
    {
      label: "Masters & Audit",
      href: "/masters",
      icon: Settings,
      color: "text-slate-600 bg-slate-100 group-hover:bg-slate-700 group-hover:text-white border-slate-200",
    },
    {
      label: "Export",
      href: "/export",
      icon: FileSpreadsheet,
      color: "text-emerald-700 bg-emerald-50 group-hover:bg-emerald-700 group-hover:text-white border-emerald-200",
    },
  ];

  return (
    <div className="space-y-6 py-2">
      {/* 1. Original Top Header & Quick Action Buttons (+ Purchase, + Sale, + Add/Less Stock, etc.) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h1 className="text-lg font-bold text-slate-900">MILKFLOW Executive Overview</h1>
          <p className="text-xs text-slate-500">
            Quick Actions &amp; Navigation for {user?.roleName || "Manager"} •{" "}
            <span className="font-mono font-medium">{today}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPurchase && (
            <button
              type="button"
              onClick={() => {
                setSupplierId(crm.suppliers[0]?.id ?? "");
                setPurItems([{ productId: crm.products[0]?.id ?? "", quantity: "50", unitCost: "22" }]);
                setOpenModal("purchase");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              + Purchase
            </button>
          )}

          {canSale && (
            <button
              type="button"
              onClick={() => {
                setCustomerId(crm.customers[0]?.id ?? "");
                setSaleItems([
                  {
                    productId: crm.products[0]?.id ?? "",
                    quantity: "10",
                    unitPrice: fmtQty(crm.products[0]?.currentRate ?? "26"),
                  },
                ]);
                setOpenModal("sale");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              + Sale
            </button>
          )}

          {canWriteInv && (
            <button
              type="button"
              onClick={() => {
                setStkProductId(crm.products[0]?.id ?? "");
                setOpenModal("stock");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50"
            >
              <Package className="h-3.5 w-3.5" />
              + Add / Less Stock
            </button>
          )}

          <button
            type="button"
            onClick={() => setOpenModal("expense")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 shadow-xs transition hover:bg-rose-100"
          >
            <Receipt className="h-3.5 w-3.5" />
            + Expense
          </button>

          {canWriteDel && (
            <>
              <button
                type="button"
                onClick={() => {
                  setDmgProductId(crm.products[0]?.id ?? "");
                  setOpenModal("damage");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                + Damage
              </button>
              <button
                type="button"
                onClick={() => {
                  setRetProductId(crm.products[0]?.id ?? "");
                  setRetRouteId(crm.routes[0]?.id ?? "");
                  setOpenModal("return");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-amber-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                + Return
              </button>
            </>
          )}

          {canWriteMasters && (
            <button
              type="button"
              onClick={() => {
                setCustRouteId(crm.routes[0]?.id ?? "");
                setOpenModal("customer");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 shadow-xs transition hover:bg-emerald-100"
            >
              <Users className="h-3.5 w-3.5" />
              + Customer
            </button>
          )}
        </div>
      </div>

      {/* 2. Operations & Navigation (Clean Icon + Name Only Cards) */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {modules.map((m) => {
          const Icon = m.icon;
          return (
            <button
              key={m.href}
              type="button"
              onClick={() => router.push(m.href)}
              onMouseEnter={() => router.prefetch(m.href)}
              className="group flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs transition-all duration-200 hover:-translate-y-1 hover:border-emerald-400 hover:shadow-md"
            >
              <div
                className={`flex h-16 w-16 items-center justify-center rounded-2xl border transition duration-200 group-hover:scale-105 ${m.color}`}
              >
                <Icon className="h-8 w-8 transition duration-200" />
              </div>
              <span className="text-center text-sm font-semibold text-slate-800 transition group-hover:text-emerald-700">
                {m.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Quick Entry Modals */}
      {/* 1. Quick Purchase Modal */}
      <ClickOpenModal
        open={openModal === "purchase"}
        title="Quick Add Purchase (Multi-Item)"
        onClose={() => setOpenModal(null)}
      >
        <form onSubmit={submitPurchase} className="space-y-3">
          <label className="block text-xs font-medium text-slate-700">
            Supplier
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              {crm.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </label>
          <div className="space-y-2 rounded-xl bg-slate-50 p-2.5">
            <div className="flex justify-between items-center">
              <span className="text-xs font-semibold">Items</span>
              <button
                type="button"
                onClick={() =>
                  setPurItems((prev) => [
                    ...prev,
                    { productId: crm.products[0]?.id ?? "", quantity: "10", unitCost: "20" },
                  ])
                }
                className="inline-flex items-center gap-1 rounded bg-slate-900 px-2 py-1 text-[11px] text-white"
              >
                <Plus className="h-3 w-3" /> Add Row
              </button>
            </div>
            {purItems.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <select
                  value={it.productId}
                  onChange={(e) =>
                    setPurItems((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, productId: e.target.value } : r))
                    )
                  }
                  className="col-span-5 rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                >
                  {crm.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={it.quantity}
                  onChange={(e) =>
                    setPurItems((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                    )
                  }
                  placeholder="Qty"
                  className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                />
                <input
                  type="text"
                  value={it.unitCost}
                  onChange={(e) =>
                    setPurItems((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, unitCost: e.target.value } : r))
                    )
                  }
                  placeholder="Rate ₹"
                  className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                />
                <div className="col-span-1 text-right">
                  {purItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPurItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            {busy ? "Saving..." : "Confirm Purchase into Stock"}
          </button>
        </form>
      </ClickOpenModal>

      {/* 2. Quick Sale Modal */}
      <ClickOpenModal
        open={openModal === "sale"}
        title="Quick Add Sale (Multi-Item)"
        onClose={() => setOpenModal(null)}
      >
        <form onSubmit={submitSale} className="space-y-3">
          <label className="block text-xs font-medium text-slate-700">
            Customer
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="">Walk-in Counter Sale</option>
              {crm.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.customer_type})
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(["CASH", "GPAY", "CREDIT"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPaymentMode(m)}
                className={`rounded-lg border px-2 py-2 text-xs font-semibold ${
                  paymentMode === m
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 text-slate-600"
                }`}
              >
                {m === "CREDIT" ? "No Cash Received" : m}
              </button>
            ))}
          </div>
          <div className="space-y-2 rounded-xl bg-slate-50 p-2.5">
            <div className="flex justify-between items-center">
              <span className="text-xs font-semibold">Items</span>
              <button
                type="button"
                onClick={() =>
                  setSaleItems((prev) => [
                    ...prev,
                    { productId: crm.products[0]?.id ?? "", quantity: "5", unitPrice: "26" },
                  ])
                }
                className="inline-flex items-center gap-1 rounded bg-slate-900 px-2 py-1 text-[11px] text-white"
              >
                <Plus className="h-3 w-3" /> Add Row
              </button>
            </div>
            {saleItems.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <select
                  value={it.productId}
                  onChange={(e) =>
                    setSaleItems((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, productId: e.target.value } : r))
                    )
                  }
                  className="col-span-5 rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                >
                  {crm.products.map((p) => {
                    const inHand =
                      crm.tradeSummary?.byProduct.find((b) => b.productId === p.id)?.inHandQty ?? "0";
                    return (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name} ({fmtQty(inHand)})
                      </option>
                    );
                  })}
                </select>
                <input
                  type="text"
                  value={it.quantity}
                  onChange={(e) =>
                    setSaleItems((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                    )
                  }
                  className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                />
                <input
                  type="text"
                  value={it.unitPrice}
                  onChange={(e) =>
                    setSaleItems((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r))
                    )
                  }
                  className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                />
                <div className="col-span-1 text-right">
                  {saleItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSaleItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {busy ? "Saving..." : "Confirm Sale"}
          </button>
        </form>
      </ClickOpenModal>

      {/* 3. Quick Damage Modal */}
      <ClickOpenModal
        open={openModal === "damage"}
        title="Quick Add Damage"
        onClose={() => setOpenModal(null)}
      >
        <form onSubmit={submitDamage} className="space-y-3">
          <label className="block text-xs font-medium text-slate-700">
            Product
            <select
              value={dmgProductId}
              onChange={(e) => setDmgProductId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              {crm.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={dmgRouteId}
              onChange={(e) => setDmgRouteId(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="">Plant / Warehouse</option>
              {crm.routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={dmgQty}
              onChange={(e) => setDmgQty(e.target.value)}
              placeholder="Qty"
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <input
            type="text"
            value={dmgReason}
            onChange={(e) => setDmgReason(e.target.value)}
            placeholder="Reason"
            required
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
          >
            {busy ? "Saving..." : "Record Damage"}
          </button>
        </form>
      </ClickOpenModal>

      {/* 4. Quick Return Modal */}
      <ClickOpenModal
        open={openModal === "return"}
        title="Quick Add Return"
        onClose={() => setOpenModal(null)}
      >
        <form onSubmit={submitReturn} className="space-y-3">
          <label className="block text-xs font-medium text-slate-700">
            Product
            <select
              value={retProductId}
              onChange={(e) => setRetProductId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              {crm.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={retRouteId}
              onChange={(e) => setRetRouteId(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="">Direct Return</option>
              {crm.routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={retQty}
              onChange={(e) => setRetQty(e.target.value)}
              placeholder="Qty"
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <input
            type="text"
            value={retReason}
            onChange={(e) => setRetReason(e.target.value)}
            placeholder="Return reason"
            required
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            {busy ? "Saving..." : "Record Return"}
          </button>
        </form>
      </ClickOpenModal>

      {/* 5. Quick Add / Less Stock Modal */}
      <ClickOpenModal
        open={openModal === "stock"}
        title="Quick Add / Less Stock"
        onClose={() => setOpenModal(null)}
      >
        <form onSubmit={submitStock} className="space-y-3">
          <label className="block text-xs font-medium text-slate-700">
            Product
            <select
              value={stkProductId}
              onChange={(e) => setStkProductId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              {crm.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-3 gap-2">
            <select
              value={stkCategory}
              onChange={(e) => setStkCategory(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
            >
              {crm.categories.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
            <select
              value={stkMode}
              onChange={(e) => setStkMode(e.target.value as "ADD" | "LESS")}
              className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
            >
              <option value="ADD">+ Add</option>
              <option value="LESS">- Less</option>
            </select>
            <input
              type="text"
              value={stkQty}
              onChange={(e) => setStkQty(e.target.value)}
              placeholder="Qty"
              required
              className="rounded-lg border border-slate-300 px-2 py-2 font-mono text-xs"
            />
          </div>
          <input
            type="text"
            value={stkReason}
            onChange={(e) => setStkReason(e.target.value)}
            placeholder="Reason"
            required
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            {busy ? "Saving..." : "Post Stock Entry"}
          </button>
        </form>
      </ClickOpenModal>

      {/* 6. Quick Customer Modal */}
      <ClickOpenModal
        open={openModal === "customer"}
        title="Quick Add Customer"
        onClose={() => setOpenModal(null)}
      >
        <form onSubmit={submitCustomer} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={custName}
              onChange={(e) => setCustName(e.target.value)}
              placeholder="Customer / Shop Name"
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              value={custPhone}
              onChange={(e) => setCustPhone(e.target.value)}
              placeholder="Phone"
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <select
              value={custType}
              onChange={(e) =>
                setCustType(e.target.value as "MONTHLY_SUBSCRIBER" | "SHOP" | "WALK_IN")
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="MONTHLY_SUBSCRIBER">Monthly Subscriber</option>
              <option value="SHOP">Shop / Store</option>
              <option value="WALK_IN">Walk-in</option>
            </select>
            <select
              value={custRouteId}
              onChange={(e) => setCustRouteId(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="">No Route</option>
              {crm.routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={custAddress}
              onChange={(e) => setCustAddress(e.target.value)}
              placeholder="Address"
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              value={custOpening}
              onChange={(e) => setCustOpening(e.target.value)}
              placeholder="Opening Bal ₹"
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            {busy ? "Saving..." : "Save Customer"}
          </button>
        </form>
      </ClickOpenModal>

      {/* 7. Quick Expense Modal */}
      <ClickOpenModal
        open={openModal === "expense"}
        title="Quick Add Expense"
        onClose={() => setOpenModal(null)}
      >
        <form onSubmit={submitExpense} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-medium text-slate-700">
              Category
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                {["FUEL", "SALARY", "FEED", "MAINTENANCE", "VEHICLE", "RENT", "OTHER"].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-700">
              Amount ₹
              <input
                type="number"
                min="1"
                step="any"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="0.00"
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
              />
            </label>
          </div>
          <div className="flex gap-2">
            {(["CASH", "GPAY"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setExpPayMode(m)}
                className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold ${
                  expPayMode === m
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 text-slate-600"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={expNotes}
            onChange={(e) => setExpNotes(e.target.value)}
            placeholder="Expense description / reason"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={busy || !expAmount}
            className="w-full rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {busy ? "Saving..." : "Record Expense"}
          </button>
        </form>
      </ClickOpenModal>
    </div>
  );
}
