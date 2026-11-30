"use client";

import React, { useState } from "react";
import { AlertTriangle, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { AccordionSection, ClickOpenModal } from "./ClickOpenPanel";
import {
  apiRequest,
  fmtQty,
  type DamageRow,
  type ReturnRow,
  type SharedTabProps,
} from "./types";

interface Props extends SharedTabProps {
  returns: ReturnRow[];
  damages: DamageRow[];
}

export function ReturnsDamagesTab({
  today,
  user,
  routes,
  products,
  customers,
  returns,
  damages,
  onNotify,
  onRefresh,
}: Props) {
  const [openDamageModal, setOpenDamageModal] = useState(false);
  const [editingDamage, setEditingDamage] = useState<DamageRow | null>(null);
  const [openReturnModal, setOpenReturnModal] = useState(false);

  const [damageDate, setDamageDate] = useState(today);
  const [dmgRouteId, setDmgRouteId] = useState(routes[0]?.id ?? "");
  const [dmgProductId, setDmgProductId] = useState(products[0]?.id ?? "");
  const [batchRef, setBatchRef] = useState("MORNING");
  const [dmgQty, setDmgQty] = useState("1");
  const [dmgReason, setDmgReason] = useState("");
  const [savingDmg, setSavingDmg] = useState(false);

  const [returnDate, setReturnDate] = useState(today);
  const [retRouteId, setRetRouteId] = useState(routes[0]?.id ?? "");
  const [retCustomerId, setRetCustomerId] = useState(customers[0]?.id ?? "");
  const [retProductId, setRetProductId] = useState(products[0]?.id ?? "");
  const [retQty, setRetQty] = useState("2");
  const [retReason, setRetReason] = useState("");
  const [savingRet, setSavingRet] = useState(false);

  const canWrite = user.permissions.includes("deliveries.write");
  const canApproveDmg = user.permissions.includes("damages.approve");
  const canInspectRet = user.permissions.includes("returns.inspect");
  const canApproveRet = user.permissions.includes("returns.approve");

  async function submitDamage(e: React.FormEvent) {
    e.preventDefault();
    setSavingDmg(true);
    try {
      if (editingDamage) {
        await apiRequest(`/api/damages/${editingDamage.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            batchRef,
            quantity: dmgQty,
            reason: dmgReason,
          }),
        });
        onNotify("success", `Damage ${editingDamage.doc_number} updated`);
      } else {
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
        onNotify("success", `Damage ${res.damage.docNumber} recorded (Pending approval)`);
      }
      setDmgReason("");
      setEditingDamage(null);
      setOpenDamageModal(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to save damage");
    } finally {
      setSavingDmg(false);
    }
  }

  function startEditDamage(d: DamageRow) {
    setEditingDamage(d);
    setDamageDate(d.damage_date);
    setBatchRef(d.batch_ref);
    setDmgQty(fmtQty(d.quantity));
    setDmgReason(d.reason);
    setOpenDamageModal(true);
  }

  async function handleDeleteDamage(id: string) {
    if (!window.confirm("Delete / cancel this damage entry?")) return;
    try {
      await apiRequest(`/api/damages/${id}`, { method: "DELETE" });
      onNotify("success", "Damage entry cancelled");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete damage failed");
    }
  }

  async function handleDeleteReturn(id: string) {
    if (!window.confirm("Delete / cancel this return entry?")) return;
    try {
      await apiRequest(`/api/returns/${id}`, { method: "DELETE" });
      onNotify("success", "Return entry cancelled");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete return failed");
    }
  }

  async function handleApproveDamage(id: string) {
    try {
      await apiRequest(`/api/damages/${id}/approve`, { method: "POST", body: "{}" });
      onNotify("success", "Damage approved & stock-out posted");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Damage approval failed");
    }
  }

  async function submitReturn(e: React.FormEvent) {
    e.preventDefault();
    setSavingRet(true);
    try {
      const res = await apiRequest<{ returnRecord: { docNumber: string } }>("/api/returns", {
        method: "POST",
        body: JSON.stringify({
          returnDate,
          routeId: retRouteId || undefined,
          customerId: retCustomerId || undefined,
          reason: retReason,
          items: [{ productId: retProductId, quantity: retQty }],
        }),
      });
      onNotify("success", `Return ${res.returnRecord.docNumber} recorded`);
      setRetReason("");
      setOpenReturnModal(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to record return");
    } finally {
      setSavingRet(false);
    }
  }

  async function handleInspectReturn(id: string, approvedForRestock: boolean) {
    try {
      await apiRequest(`/api/returns/${id}/inspect`, {
        method: "POST",
        body: JSON.stringify({
          inspectionNotes: approvedForRestock
            ? "Inspected OK — safe to restock"
            : "Inspected — reject restock",
          approvedForRestock,
        }),
      });
      onNotify("success", "Return marked INSPECTED");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Inspection failed");
    }
  }

  async function handleApproveReturn(id: string) {
    try {
      await apiRequest(`/api/returns/${id}/approve`, { method: "POST" });
      onNotify("success", "Return approved & stock updated");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Return approval failed");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Damage & Return Operations</h2>
          <p className="text-xs text-slate-500">
            Click a button to enter Damage or Return with approval workflow
          </p>
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingDamage(null);
                setDamageDate(today);
                setOpenDamageModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Add Damage
            </button>
            <button
              type="button"
              onClick={() => {
                setReturnDate(today);
                setOpenReturnModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Add Return
            </button>
          </div>
        )}
      </div>

      <AccordionSection title="Damages Register" badge={`${damages.length} entries`} defaultOpen>
        {damages.length === 0 ? (
          <p className="text-xs text-slate-500">No damage entries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pr-2">Doc</th>
                  <th className="py-1.5 pr-2">Date</th>
                  <th className="py-1.5 pr-2">Product</th>
                  <th className="py-1.5 pr-2 text-right">Qty</th>
                  <th className="py-1.5 pr-2">Reason</th>
                  <th className="py-1.5 pr-2">Status</th>
                  <th className="py-1.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {damages.map((d) => (
                  <tr key={d.id} className="border-b border-slate-100 last:border-none">
                    <td className="py-1.5 pr-2 font-mono">{d.doc_number}</td>
                    <td className="py-1.5 pr-2 font-mono">{d.damage_date}</td>
                    <td className="py-1.5 pr-2">{d.product_name}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{fmtQty(d.quantity)}</td>
                    <td className="py-1.5 pr-2">{d.reason}</td>
                    <td className="py-1.5 pr-2 font-mono">{d.status}</td>
                    <td className="py-1.5 text-right space-x-1">
                      {d.status === "PENDING" && canWrite && (
                        <button
                          type="button"
                          onClick={() => startEditDamage(d)}
                          className="inline-flex items-center rounded border border-slate-300 px-1.5 py-1 text-[11px] hover:bg-slate-100"
                          title="Edit Damage"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                      {d.status === "PENDING" && canApproveDmg && (
                        <button
                          type="button"
                          onClick={() => void handleApproveDamage(d.id)}
                          className="rounded bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                        >
                          Approve Stock-Out
                        </button>
                      )}
                      {canApproveDmg && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDamage(d.id)}
                          className="inline-flex items-center rounded border border-rose-200 px-1.5 py-1 text-[11px] text-rose-700 hover:bg-rose-50"
                          title="Delete Damage"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AccordionSection>

      <AccordionSection
        title="Returns Workflow (Recorded → Inspected → Approved)"
        badge={`${returns.length} entries`}
        defaultOpen
      >
        {returns.length === 0 ? (
          <p className="text-xs text-slate-500">No returns recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pr-2">Doc</th>
                  <th className="py-1.5 pr-2">Date</th>
                  <th className="py-1.5 pr-2">Route / Customer</th>
                  <th className="py-1.5 pr-2">Reason</th>
                  <th className="py-1.5 pr-2">Status</th>
                  <th className="py-1.5 text-right">Workflow Actions</th>
                </tr>
              </thead>
              <tbody>
                {returns.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 last:border-none">
                    <td className="py-1.5 pr-2 font-mono">{r.doc_number}</td>
                    <td className="py-1.5 pr-2 font-mono">{r.return_date}</td>
                    <td className="py-1.5 pr-2">{r.route_name ?? r.customer_name ?? "-"}</td>
                    <td className="py-1.5 pr-2">{r.reason}</td>
                    <td className="py-1.5 pr-2 font-mono">{r.status}</td>
                    <td className="py-1.5 text-right space-x-1">
                      {r.status === "RECORDED" && canInspectRet && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleInspectReturn(r.id, true)}
                            className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            Inspect (Restock OK)
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleInspectReturn(r.id, false)}
                            className="rounded border border-slate-300 px-2 py-1 text-[11px] hover:bg-slate-100"
                          >
                            Inspect (Reject)
                          </button>
                        </>
                      )}
                      {r.status === "INSPECTED" && canApproveRet && (
                        <button
                          type="button"
                          onClick={() => void handleApproveReturn(r.id)}
                          className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                        >
                          Approve Final
                        </button>
                      )}
                      {canApproveRet && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteReturn(r.id)}
                          className="inline-flex items-center rounded border border-rose-200 px-1.5 py-1 text-[11px] text-rose-700 hover:bg-rose-50"
                          title="Delete Return"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AccordionSection>

      <ClickOpenModal
        open={openDamageModal}
        title={editingDamage ? `Edit Damage ${editingDamage.doc_number}` : "Add Damage Entry"}
        onClose={() => {
          setEditingDamage(null);
          setOpenDamageModal(false);
        }}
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
            <label className="mb-1 block text-xs font-medium text-slate-700">Route</label>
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
            <label className="mb-1 block text-xs font-medium text-slate-700">Qty</label>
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
              placeholder="e.g., Torn pouch / spoiled packet"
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
              {savingDmg ? "Recording..." : "Save Damage"}
            </button>
          </div>
        </form>
      </ClickOpenModal>

      <ClickOpenModal
        open={openReturnModal}
        title="Add Return Entry"
        onClose={() => setOpenReturnModal(false)}
      >
        <form onSubmit={submitReturn} className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Return Date</label>
            <input
              type="date"
              value={returnDate}
              onChange={(e) => setReturnDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Route</label>
            <select
              value={retRouteId}
              onChange={(e) => setRetRouteId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="">Direct / No Route</option>
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Customer</label>
            <select
              value={retCustomerId}
              onChange={(e) => setRetCustomerId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="">Route Return (General)</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Product (Dropdown)</label>
            <select
              value={retProductId}
              onChange={(e) => setRetProductId(e.target.value)}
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
            <label className="mb-1 block text-xs font-medium text-slate-700">Qty</label>
            <input
              type="text"
              value={retQty}
              onChange={(e) => setRetQty(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Return Reason</label>
            <input
              type="text"
              value={retReason}
              onChange={(e) => setRetReason(e.target.value)}
              placeholder="e.g., Unsold packets returned"
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={savingRet}
              className="w-full rounded-lg bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {savingRet ? "Recording..." : "Save Return"}
            </button>
          </div>
        </form>
      </ClickOpenModal>
    </div>
  );
}
