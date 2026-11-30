"use client";

import React, { useState } from "react";
import { FileText, Plus, Trash2 } from "lucide-react";
import { AccordionSection, ClickOpenModal } from "./ClickOpenPanel";
import {
  apiRequest,
  fmtMoney,
  fmtQty,
  type DeliveryRow,
  type InvoiceRow,
  type SharedTabProps,
} from "./types";

interface Props extends SharedTabProps {
  deliveries: DeliveryRow[];
  invoices: InvoiceRow[];
}

export function DeliveryBillingTab({
  today,
  user,
  routes,
  products,
  customers,
  deliveries,
  invoices,
  onNotify,
  onRefresh,
}: Props) {
  const [openAddDelivery, setOpenAddDelivery] = useState(false);
  const [openGenerateBill, setOpenGenerateBill] = useState(false);

  const [deliveryDate, setDeliveryDate] = useState(today);
  const [routeId, setRouteId] = useState(routes[0]?.id ?? "");
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [plannedQty, setPlannedQty] = useState("2");
  const [deliveredQty, setDeliveredQty] = useState("2");
  const [notDeliveredReason, setNotDeliveredReason] = useState("");
  const [allowNeg, setAllowNeg] = useState(false);
  const [negReason, setNegReason] = useState("");
  const [savingDel, setSavingDel] = useState(false);

  const [billCustomerId, setBillCustomerId] = useState(
    customers.find((c) => c.customer_type === "MONTHLY_SUBSCRIBER")?.id ?? customers[0]?.id ?? ""
  );
  const [billingMonth, setBillingMonth] = useState(today.slice(0, 7));
  const [discount, setDiscount] = useState("0");
  const [savingBill, setSavingBill] = useState(false);

  const canDeliver = user.permissions.includes("deliveries.write");
  const canOverrideNeg = user.permissions.includes("inventory.override_negative");
  const canBill = user.permissions.includes("billing.write");
  const canFinalize = user.permissions.includes("billing.finalize");

  const plannedNum = Number(plannedQty) || 0;
  const deliveredNum = Number(deliveredQty) || 0;
  const computedNotDelivered = fmtQty(Math.max(0, plannedNum - deliveredNum));

  async function submitDelivery(e: React.FormEvent) {
    e.preventDefault();
    setSavingDel(true);
    try {
      const res = await apiRequest<{ delivery: { docNumber: string } }>("/api/deliveries", {
        method: "POST",
        body: JSON.stringify({
          deliveryDate,
          routeId,
          customerId,
          allowNegativeStock: allowNeg,
          negativeOverrideReason: allowNeg ? negReason : undefined,
          items: [
            {
              productId,
              plannedQty,
              deliveredQty,
              notDeliveredQty: computedNotDelivered,
              notDeliveredReason: Number(computedNotDelivered) > 0 ? notDeliveredReason : "",
            },
          ],
        }),
      });
      onNotify("success", `Delivery ${res.delivery.docNumber} saved`);
      setNotDeliveredReason("");
      setAllowNeg(false);
      setOpenAddDelivery(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delivery entry failed");
    } finally {
      setSavingDel(false);
    }
  }

  async function handleReconcile(id: string) {
    try {
      await apiRequest(`/api/deliveries/${id}/reconcile`, {
        method: "POST",
        body: JSON.stringify({ reconciliationNote: "Day-end reconciled via UI" }),
      });
      onNotify("success", "Delivery reconciled");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Reconciliation failed");
    }
  }

  async function handleGenerateInvoice(e: React.FormEvent) {
    e.preventDefault();
    setSavingBill(true);
    try {
      const res = await apiRequest<{
        idempotentHit: boolean;
        invoice: { invoiceNumber: string; totalAmount: string };
      }>("/api/billing/generate", {
        method: "POST",
        body: JSON.stringify({
          customerId: billCustomerId,
          billingMonth,
          discount,
        }),
      });
      onNotify(
        "success",
        `${res.idempotentHit ? "Existing" : "Generated"} invoice ${res.invoice.invoiceNumber} (₹${res.invoice.totalAmount})`
      );
      setOpenGenerateBill(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Billing generation failed");
    } finally {
      setSavingBill(false);
    }
  }

  async function handleFinalizeInvoice(id: string) {
    try {
      await apiRequest(`/api/billing/${id}/finalize`, { method: "POST" });
      onNotify("success", "Invoice finalized & locked");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Finalize failed");
    }
  }

  async function handleDeleteDelivery(id: string) {
    if (!window.confirm("Cancel this delivery and reverse its stock movement?")) return;
    try {
      await apiRequest(`/api/deliveries/${id}`, { method: "DELETE" });
      onNotify("success", "Delivery cancelled & stock reversed");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Cancel delivery failed");
    }
  }

  async function handleDeleteInvoice(id: string) {
    if (!window.confirm("Delete this draft invoice?")) return;
    try {
      await apiRequest(`/api/billing/${id}`, { method: "DELETE" });
      onNotify("success", "Draft invoice deleted");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete invoice failed");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Route Deliveries (4 Routes) & Monthly Billing
          </h2>
          <p className="text-xs text-slate-500">
            Click a button to enter delivery or generate an invoice
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canDeliver && (
            <button
              type="button"
              onClick={() => {
                setDeliveryDate(today);
                setOpenAddDelivery(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Enter Daily Delivery
            </button>
          )}
          {canBill && (
            <button
              type="button"
              onClick={() => {
                setBillingMonth(today.slice(0, 7));
                setOpenGenerateBill(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <FileText className="h-3.5 w-3.5" />
              Generate Monthly Bill
            </button>
          )}
        </div>
      </div>

      <AccordionSection
        title="Recent Daily Deliveries"
        badge={`${deliveries.length} records`}
        defaultOpen
      >
        {deliveries.length === 0 ? (
          <p className="text-xs text-slate-500">No deliveries entered yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pr-2">Doc</th>
                  <th className="py-1.5 pr-2">Date</th>
                  <th className="py-1.5 pr-2">Route</th>
                  <th className="py-1.5 pr-2">Customer</th>
                  <th className="py-1.5 pr-2">Status</th>
                  <th className="py-1.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id} className="border-b border-slate-100 last:border-none">
                    <td className="py-1.5 pr-2 font-mono">{d.doc_number}</td>
                    <td className="py-1.5 pr-2 font-mono">{d.delivery_date}</td>
                    <td className="py-1.5 pr-2">{d.route_name}</td>
                    <td className="py-1.5 pr-2">{d.customer_name}</td>
                    <td className="py-1.5 pr-2 font-mono">{d.status}</td>
                    <td className="py-1.5 text-right space-x-1">
                      {d.status === "RECORDED" && canDeliver && (
                        <button
                          type="button"
                          onClick={() => void handleReconcile(d.id)}
                          className="rounded border border-slate-300 px-2 py-0.5 text-[11px] hover:bg-slate-100"
                        >
                          Reconcile
                        </button>
                      )}
                      {canDeliver && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDelivery(d.id)}
                          className="inline-flex items-center rounded border border-rose-200 px-1.5 py-0.5 text-[11px] text-rose-700 hover:bg-rose-50"
                          title="Cancel Delivery"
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

      <AccordionSection title="Monthly Invoices" badge={`${invoices.length} invoices`} defaultOpen>
        {invoices.length === 0 ? (
          <p className="text-xs text-slate-500">No monthly invoices generated yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pr-2">Invoice</th>
                  <th className="py-1.5 pr-2">Customer</th>
                  <th className="py-1.5 pr-2">Days</th>
                  <th className="py-1.5 pr-2 text-right">Total</th>
                  <th className="py-1.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id} className="border-b border-slate-100 last:border-none">
                    <td className="py-1.5 pr-2 font-mono">{inv.invoice_number}</td>
                    <td className="py-1.5 pr-2">{inv.customer_name}</td>
                    <td className="py-1.5 pr-2 font-mono">{inv.billable_days}</td>
                    <td className="py-1.5 pr-2 text-right font-mono font-semibold">
                      {fmtMoney(inv.total_amount)}
                    </td>
                    <td className="py-1.5 text-right space-x-1">
                      {inv.status === "DRAFT" && canFinalize ? (
                        <button
                          type="button"
                          onClick={() => void handleFinalizeInvoice(inv.id)}
                          className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Finalize
                        </button>
                      ) : (
                        <span className="font-mono text-[11px] text-slate-500">{inv.status}</span>
                      )}
                      {inv.status === "DRAFT" && canBill && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteInvoice(inv.id)}
                          className="inline-flex items-center rounded border border-rose-200 px-1.5 py-0.5 text-[11px] text-rose-700 hover:bg-rose-50"
                          title="Delete Draft Invoice"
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
        open={openAddDelivery}
        title="Enter Daily Delivery"
        onClose={() => setOpenAddDelivery(false)}
      >
        <form onSubmit={submitDelivery} className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Delivery Date</label>
            <input
              type="date"
              value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Route</label>
            <select
              value={routeId}
              onChange={(e) => setRouteId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Customer</label>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.customer_type})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Product (Dropdown)</label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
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
            <label className="mb-1 block text-xs font-medium text-slate-700">Planned Qty</label>
            <input
              type="text"
              value={plannedQty}
              onChange={(e) => setPlannedQty(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Delivered Qty</label>
            <input
              type="text"
              value={deliveredQty}
              onChange={(e) => setDeliveredQty(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <div className="sm:col-span-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
            Not-Delivered Qty (never billed):{" "}
            <span className="font-mono font-bold">{computedNotDelivered}</span>
          </div>
          {Number(computedNotDelivered) > 0 && (
            <div className="sm:col-span-2">
              <input
                type="text"
                value={notDeliveredReason}
                onChange={(e) => setNotDeliveredReason(e.target.value)}
                placeholder="Not-delivered reason"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>
          )}
          {canOverrideNeg && (
            <div className="space-y-1.5 sm:col-span-2">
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
                  placeholder="Override reason"
                  required
                  className="w-full rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs"
                />
              )}
            </div>
          )}
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={savingDel}
              className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {savingDel ? "Saving..." : "Record Delivery"}
            </button>
          </div>
        </form>
      </ClickOpenModal>

      <ClickOpenModal
        open={openGenerateBill}
        title="Generate Monthly Invoice"
        onClose={() => setOpenGenerateBill(false)}
      >
        <form onSubmit={handleGenerateInvoice} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Customer</label>
            <select
              value={billCustomerId}
              onChange={(e) => setBillCustomerId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.customer_type})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Billing Month</label>
            <input
              type="month"
              value={billingMonth}
              onChange={(e) => setBillingMonth(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Discount ₹</label>
            <input
              type="text"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={savingBill}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {savingBill ? "Generating..." : "Generate Invoice (Idempotent)"}
            </button>
          </div>
        </form>
      </ClickOpenModal>
    </div>
  );
}
