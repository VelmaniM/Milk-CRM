"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, PauseCircle, Pencil, Plus, Trash2 } from "lucide-react";
import { ClickOpenModal } from "./ClickOpenPanel";
import { apiRequest, fmtMoney, fmtQty, type CustomerRow, type SharedTabProps } from "./types";

export function CustomersTab({
  today,
  user,
  routes,
  products,
  customers,
  onNotify,
  onRefresh,
}: SharedTabProps) {
  const [routeFilter, setRouteFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [openAddModal, setOpenAddModal] = useState(false);
  const [editTarget, setEditTarget] = useState<CustomerRow | null>(null);
  const [subTarget, setSubTarget] = useState<CustomerRow | null>(null);
  const [pauseTarget, setPauseTarget] = useState<CustomerRow | null>(null);

  // Add Customer fields
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [customerType, setCustomerType] = useState<"MONTHLY_SUBSCRIBER" | "SHOP" | "WALK_IN">(
    "MONTHLY_SUBSCRIBER"
  );
  const [routeId, setRouteId] = useState(routes[0]?.id ?? "");
  const [address, setAddress] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [withSub, setWithSub] = useState(true);
  const [subProdId, setSubProdId] = useState(products[0]?.id ?? "");
  const [subQty, setSubQty] = useState("2");

  // Edit Customer fields
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editType, setEditType] = useState<"MONTHLY_SUBSCRIBER" | "SHOP" | "WALK_IN">("SHOP");
  const [editRouteId, setEditRouteId] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editOpening, setEditOpening] = useState("0");

  // Add Subscription fields
  const [newSubProdId, setNewSubProdId] = useState(products[0]?.id ?? "");
  const [newSubQty, setNewSubQty] = useState("2");
  const [newSubFrom, setNewSubFrom] = useState(today);

  // Add Pause fields
  const [pauseStart, setPauseStart] = useState(today);
  const [pauseEnd, setPauseEnd] = useState(today);
  const [pauseReason, setPauseReason] = useState("Out of station");

  const [busy, setBusy] = useState(false);
  const canWrite = user.permissions.includes("masters.write");

  const filtered = customers.filter((c) => {
    const okRoute = !routeFilter || c.route_id === routeFilter;
    const okType = !typeFilter || c.customer_type === typeFilter;
    const q = search.trim().toLowerCase();
    const okSearch =
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.code.toLowerCase().includes(q) ||
      (c.phone ?? "").toLowerCase().includes(q);
    return okRoute && okType && okSearch;
  });

  async function handleAddCustomer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest("/api/customers", {
        method: "POST",
        body: JSON.stringify({
          name,
          phone,
          customerType,
          routeId: routeId || undefined,
          address,
          openingBalance,
          subscription:
            withSub && subProdId
              ? { productId: subProdId, dailyQty: subQty, effectiveFrom: today }
              : undefined,
        }),
      });
      onNotify("success", `Customer "${name}" added`);
      setName("");
      setPhone("");
      setAddress("");
      setOpeningBalance("0");
      setOpenAddModal(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to add customer");
    } finally {
      setBusy(false);
    }
  }

  function startEdit(c: CustomerRow) {
    setEditTarget(c);
    setEditName(c.name);
    setEditPhone(c.phone ?? "");
    setEditType(c.customer_type as "MONTHLY_SUBSCRIBER" | "SHOP" | "WALK_IN");
    setEditRouteId(c.route_id ?? "");
    setEditAddress(c.address ?? "");
    setEditOpening(fmtQty(c.openingBalance ?? "0"));
  }

  async function handleEditCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/api/customers/${editTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editName,
          phone: editPhone,
          customerType: editType,
          routeId: editRouteId || null,
          address: editAddress,
          openingBalance: editOpening,
        }),
      });
      onNotify("success", `Customer "${editName}" updated`);
      setEditTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSubscription(e: React.FormEvent) {
    e.preventDefault();
    if (!subTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/api/customers/${subTarget.id}/subscriptions`, {
        method: "POST",
        body: JSON.stringify({
          productId: newSubProdId,
          dailyQty: newSubQty,
          effectiveFrom: newSubFrom,
        }),
      });
      onNotify("success", `Daily package added for ${subTarget.name}`);
      setSubTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to add subscription");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddPause(e: React.FormEvent) {
    e.preventDefault();
    if (!pauseTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/api/customers/${pauseTarget.id}/pauses`, {
        method: "POST",
        body: JSON.stringify({
          pauseStart,
          pauseEnd,
          reason: pauseReason,
        }),
      });
      onNotify("success", `Pause recorded for ${pauseTarget.name}`);
      setPauseTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to add pause");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCustomer(c: CustomerRow) {
    if (!window.confirm(`Delete customer "${c.name}"?`)) return;
    try {
      await apiRequest(`/api/customers/${c.id}`, { method: "DELETE" });
      onNotify("success", `Customer "${c.name}" deleted`);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete failed");
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Search</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, code, or phone..."
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Route</label>
            <select
              value={routeFilter}
              onChange={(e) => setRouteFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="">All Routes</option>
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Type</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="">All Types</option>
              <option value="MONTHLY_SUBSCRIBER">Monthly Subscriber</option>
              <option value="SHOP">Shop / Store</option>
              <option value="WALK_IN">Walk-in</option>
            </select>
          </div>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setOpenAddModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Customer
          </button>
        )}
      </div>

      {/* Customer Directory + Tally Period Breakdown */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Customers ({filtered.length}) — Click Row for Details, Subscriptions & Tally Ledger
          </h2>
        </div>
        {filtered.length === 0 ? (
          <p className="text-xs text-slate-500">No customers match this filter.</p>
        ) : (
          <div className="space-y-2">
            {filtered.map((c) => {
              const isOpen = expandedId === c.id;
              return (
                <div key={c.id} className="rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : c.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-2.5">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-400" />
                      )}
                      <span className="font-mono font-semibold text-slate-500">{c.code}</span>
                      <span className="font-bold text-slate-900">{c.name}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                        {c.customer_type}
                      </span>
                      {c.route_name && (
                        <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                          {c.route_name}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-4 font-mono">
                      <span className="text-slate-500">{c.phone || "No phone"}</span>
                      <span className="text-emerald-700 font-semibold">
                        Sales {fmtMoney(c.periodSummary?.salesAmount)}
                      </span>
                      <span className="text-amber-700 font-semibold">
                        Credit {fmtMoney(c.periodSummary?.creditAmount)}
                      </span>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-slate-100 bg-slate-50 p-3.5 text-xs space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-slate-700">
                          <span className="font-semibold">Address:</span>{" "}
                          {c.address || "Not specified"} •{" "}
                          <span className="font-semibold">Opening Balance:</span>{" "}
                          <span className="font-mono">{fmtMoney(c.openingBalance)}</span>
                        </div>
                        {canWrite && (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEdit(c)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSubTarget(c);
                                setNewSubFrom(today);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              <Plus className="h-3 w-3" /> Add Package
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPauseTarget(c);
                                setPauseStart(today);
                                setPauseEnd(today);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                            >
                              <PauseCircle className="h-3 w-3" /> Add Pause
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteCustomer(c)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3 w-3" /> Delete
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Tally Period Summary for this Customer */}
                      {c.periodSummary && (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
                            <p className="text-[10px] text-slate-500">Period Sales</p>
                            <p className="font-mono font-bold">
                              {fmtMoney(c.periodSummary.salesAmount)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
                            <p className="text-[10px] text-slate-500">Cash Paid</p>
                            <p className="font-mono font-bold text-emerald-700">
                              {fmtMoney(c.periodSummary.cashAmount)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
                            <p className="text-[10px] text-slate-500">GPay Paid</p>
                            <p className="font-mono font-bold text-sky-700">
                              {fmtMoney(c.periodSummary.gpayAmount)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
                            <p className="text-[10px] text-slate-500">No Cash (Credit)</p>
                            <p className="font-mono font-bold text-amber-700">
                              {fmtMoney(c.periodSummary.creditAmount)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
                            <p className="text-[10px] text-slate-500">Delivered Qty</p>
                            <p className="font-mono font-bold">
                              {fmtQty(c.periodSummary.deliveredQty)} (
                              {fmtMoney(c.periodSummary.deliveryAmount)})
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200">
                          <p className="mb-1 font-semibold text-slate-700">
                            Daily Subscriptions ({c.subscriptions?.length ?? 0})
                          </p>
                          {(c.subscriptions?.length ?? 0) === 0 ? (
                            <p className="text-[11px] text-slate-400">No active package.</p>
                          ) : (
                            <ul className="space-y-1">
                              {c.subscriptions?.map((s) => (
                                <li key={s.id} className="flex justify-between text-[11px]">
                                  <span>
                                    {s.productCode} — {s.productName} (from {s.effectiveFrom})
                                  </span>
                                  <span className="font-mono font-bold">
                                    {fmtQty(s.dailyQty)} / day
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200">
                          <p className="mb-1 font-semibold text-slate-700">
                            Recent Pauses ({c.pauses?.length ?? 0})
                          </p>
                          {(c.pauses?.length ?? 0) === 0 ? (
                            <p className="text-[11px] text-slate-400">No pauses recorded.</p>
                          ) : (
                            <ul className="space-y-1">
                              {c.pauses?.map((p) => (
                                <li key={p.id} className="flex justify-between text-[11px]">
                                  <span className="font-mono">
                                    {p.pause_start} → {p.pause_end}
                                  </span>
                                  <span className="text-slate-600">{p.reason}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal: Add Customer */}
      <ClickOpenModal
        open={openAddModal}
        title="Add New Customer / Shop"
        onClose={() => setOpenAddModal(false)}
      >
        <form onSubmit={handleAddCustomer} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Customer / Shop Name"
                required
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit mobile"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Customer Type</label>
              <select
                value={customerType}
                onChange={(e) =>
                  setCustomerType(e.target.value as "MONTHLY_SUBSCRIBER" | "SHOP" | "WALK_IN")
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="MONTHLY_SUBSCRIBER">Monthly Subscriber</option>
                <option value="SHOP">Shop / Store</option>
                <option value="WALK_IN">Walk-in</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Delivery Route</label>
              <select
                value={routeId}
                onChange={(e) => setRouteId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="">No Route</option>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street / Area"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Opening Balance ₹
              </label>
              <input
                type="text"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={withSub}
                onChange={(e) => setWithSub(e.target.checked)}
              />
              Assign Daily Milk Package Now
            </label>
            {withSub && (
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={subProdId}
                  onChange={(e) => setSubProdId(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={subQty}
                  onChange={(e) => setSubQty(e.target.value)}
                  placeholder="Daily Qty"
                  className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? "Saving..." : "Save Customer"}
          </button>
        </form>
      </ClickOpenModal>

      {/* Modal: Edit Customer */}
      <ClickOpenModal
        open={Boolean(editTarget)}
        title={`Edit Customer: ${editTarget?.name ?? ""}`}
        onClose={() => setEditTarget(null)}
      >
        <form onSubmit={handleEditCustomer} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="Name"
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              placeholder="Phone"
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <select
              value={editType}
              onChange={(e) =>
                setEditType(e.target.value as "MONTHLY_SUBSCRIBER" | "SHOP" | "WALK_IN")
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="MONTHLY_SUBSCRIBER">Monthly Subscriber</option>
              <option value="SHOP">Shop / Store</option>
              <option value="WALK_IN">Walk-in</option>
            </select>
            <select
              value={editRouteId}
              onChange={(e) => setEditRouteId(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="">No Route</option>
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={editAddress}
              onChange={(e) => setEditAddress(e.target.value)}
              placeholder="Address"
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              value={editOpening}
              onChange={(e) => setEditOpening(e.target.value)}
              placeholder="Opening Balance ₹"
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {busy ? "Updating..." : "Update Customer"}
          </button>
        </form>
      </ClickOpenModal>

      {/* Modal: Add Daily Subscription */}
      <ClickOpenModal
        open={Boolean(subTarget)}
        title={`Add Daily Package for ${subTarget?.name ?? ""}`}
        onClose={() => setSubTarget(null)}
      >
        <form onSubmit={handleAddSubscription} className="space-y-3">
          <select
            value={newSubProdId}
            onChange={(e) => setNewSubProdId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={newSubQty}
              onChange={(e) => setNewSubQty(e.target.value)}
              placeholder="Daily Qty"
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
            <input
              type="date"
              value={newSubFrom}
              onChange={(e) => setNewSubFrom(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Save Subscription
          </button>
        </form>
      </ClickOpenModal>

      {/* Modal: Add Pause */}
      <ClickOpenModal
        open={Boolean(pauseTarget)}
        title={`Pause Subscription for ${pauseTarget?.name ?? ""}`}
        onClose={() => setPauseTarget(null)}
      >
        <form onSubmit={handleAddPause} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={pauseStart}
              onChange={(e) => setPauseStart(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <input
              type="date"
              value={pauseEnd}
              onChange={(e) => setPauseEnd(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <input
            type="text"
            value={pauseReason}
            onChange={(e) => setPauseReason(e.target.value)}
            placeholder="Pause reason"
            required
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Save Pause
          </button>
        </form>
      </ClickOpenModal>
    </div>
  );
}

