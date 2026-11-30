"use client";

import React, { useState } from "react";
import { Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { AccordionSection, ClickOpenModal } from "./ClickOpenPanel";
import {
  apiRequest,
  fmtMoney,
  fmtQty,
  type AuditRow,
  type ProductRow,
  type RouteRow,
  type SharedTabProps,
  type SupplierRow,
} from "./types";

interface Props extends SharedTabProps {
  auditLogs: AuditRow[];
}

export function MastersAuditTab({
  today,
  user,
  routes,
  products,
  customers,
  suppliers,
  auditLogs,
  onNotify,
  onRefresh,
}: Props) {
  const [openModal, setOpenModal] = useState<
    null | "rate" | "product" | "customer" | "supplier" | "route"
  >(null);

  const [editingProduct, setEditingProduct] = useState<ProductRow | null>(null);
  const [prodCode, setProdCode] = useState("");
  const [prodName, setProdName] = useState("");
  const [prodRate, setProdRate] = useState("0");

  const [rateProdId, setRateProdId] = useState(products[0]?.id ?? "");
  const [newRate, setNewRate] = useState("26");
  const [effDate, setEffDate] = useState(today);
  const [rateReason, setRateReason] = useState("");

  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custType, setCustType] = useState<"MONTHLY_SUBSCRIBER" | "SHOP" | "WALK_IN">(
    "MONTHLY_SUBSCRIBER"
  );
  const [custRouteId, setCustRouteId] = useState(routes[0]?.id ?? "");

  const [editingSupplier, setEditingSupplier] = useState<SupplierRow | null>(null);
  const [supName, setSupName] = useState("");
  const [supPhone, setSupPhone] = useState("");

  const [editingRoute, setEditingRoute] = useState<RouteRow | null>(null);
  const [routeCode, setRouteCode] = useState("");
  const [routeName, setRouteName] = useState("");
  const [driverName, setDriverName] = useState("");

  const canWriteMasters = user.permissions.includes("masters.write");

  async function submitProduct(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingProduct) {
        await apiRequest(`/api/products/${editingProduct.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: prodName,
            currentRate: prodRate,
            effectiveFrom: today,
            reason: "Product details updated",
          }),
        });
        onNotify("success", `Product ${prodName} updated`);
      } else {
        await apiRequest("/api/products", {
          method: "POST",
          body: JSON.stringify({ code: prodCode, name: prodName, currentRate: prodRate }),
        });
        onNotify("success", `Product ${prodCode} added`);
      }
      setEditingProduct(null);
      setProdCode("");
      setProdName("");
      setOpenModal(null);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to save product");
    }
  }

  async function deleteProduct(p: ProductRow) {
    if (!window.confirm(`Delete product "${p.name}"?`)) return;
    try {
      await apiRequest(`/api/products/${p.id}`, { method: "DELETE" });
      onNotify("success", `Product ${p.name} deleted`);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete failed");
    }
  }

  async function submitRate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(`/api/products/${rateProdId}`, {
        method: "PATCH",
        body: JSON.stringify({
          currentRate: newRate,
          effectiveFrom: effDate,
          reason: rateReason || "Rate updated",
        }),
      });
      onNotify("success", `Rate updated to ${fmtMoney(newRate)} effective ${effDate}`);
      setRateReason("");
      setOpenModal(null);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to update rate");
    }
  }

  async function submitCustomer(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest("/api/customers", {
        method: "POST",
        body: JSON.stringify({
          name: custName,
          phone: custPhone,
          customerType: custType,
          routeId: custRouteId || undefined,
        }),
      });
      onNotify("success", `Customer ${custName} added`);
      setCustName("");
      setCustPhone("");
      setOpenModal(null);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to add customer");
    }
  }

  async function submitSupplier(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingSupplier) {
        await apiRequest(`/api/suppliers/${editingSupplier.id}`, {
          method: "PATCH",
          body: JSON.stringify({ name: supName, phone: supPhone }),
        });
        onNotify("success", `Supplier ${supName} updated`);
      } else {
        await apiRequest("/api/suppliers", {
          method: "POST",
          body: JSON.stringify({ name: supName, phone: supPhone }),
        });
        onNotify("success", `Supplier ${supName} added`);
      }
      setEditingSupplier(null);
      setSupName("");
      setSupPhone("");
      setOpenModal(null);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to save supplier");
    }
  }

  async function deleteSupplier(s: SupplierRow) {
    if (!window.confirm(`Delete supplier "${s.name}"?`)) return;
    try {
      await apiRequest(`/api/suppliers/${s.id}`, { method: "DELETE" });
      onNotify("success", `Supplier ${s.name} deleted`);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete failed");
    }
  }

  async function submitRoute(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingRoute) {
        await apiRequest(`/api/routes/${editingRoute.id}`, {
          method: "PATCH",
          body: JSON.stringify({ name: routeName, driverName }),
        });
        onNotify("success", `Route ${routeName} updated`);
      } else {
        await apiRequest("/api/routes", {
          method: "POST",
          body: JSON.stringify({ code: routeCode, name: routeName, driverName }),
        });
        onNotify("success", `Route ${routeName} added`);
      }
      setEditingRoute(null);
      setRouteCode("");
      setRouteName("");
      setDriverName("");
      setOpenModal(null);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Failed to save route");
    }
  }

  async function deleteRoute(r: RouteRow) {
    if (!window.confirm(`Delete route "${r.name}"?`)) return;
    try {
      await apiRequest(`/api/routes/${r.id}`, { method: "DELETE" });
      onNotify("success", `Route ${r.name} deleted`);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete failed");
    }
  }

  return (
    <div className="space-y-4">
      {canWriteMasters && (
        <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <button
            type="button"
            onClick={() => {
              setEffDate(today);
              setOpenModal("rate");
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Tag className="h-3.5 w-3.5" />
            Update Product Rate
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingProduct(null);
              setProdCode("");
              setProdName("");
              setProdRate("0");
              setOpenModal("product");
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Product
          </button>
          <button
            type="button"
            onClick={() => setOpenModal("customer")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Customer
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingSupplier(null);
              setSupName("");
              setSupPhone("");
              setOpenModal("supplier");
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Supplier
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingRoute(null);
              setRouteCode("");
              setRouteName("");
              setDriverName("");
              setOpenModal("route");
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Route
          </button>
        </div>
      )}

      <AccordionSection title="Products Master" badge={`${products.length} products`} defaultOpen>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
            >
              <div>
                <span className="mr-1.5 font-mono font-semibold text-slate-500">{p.code}</span>
                <span className="font-medium text-slate-900">{p.name}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-emerald-700">
                  {fmtMoney(p.currentRate)}
                </span>
                {canWriteMasters && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProduct(p);
                        setProdCode(p.code);
                        setProdName(p.name);
                        setProdRate(fmtQty(p.currentRate));
                        setOpenModal("product");
                      }}
                      className="rounded p-1 text-slate-500 hover:bg-white hover:text-slate-900"
                      title="Edit Product"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteProduct(p)}
                      className="rounded p-1 text-rose-600 hover:bg-rose-50"
                      title="Delete Product"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </AccordionSection>

      <AccordionSection
        title="Customers, Suppliers & Routes"
        badge={`${customers.length} customers • ${suppliers.length} suppliers • ${routes.length} routes`}
        defaultOpen
      >
        <div className="grid gap-3 md:grid-cols-3 text-xs">
          <div className="space-y-1">
            <p className="font-semibold text-slate-700">Customers</p>
            {customers.map((c) => (
              <div key={c.id} className="flex justify-between rounded bg-slate-50 px-2.5 py-1.5">
                <span className="font-medium">{c.name}</span>
                <span className="font-mono text-[10px] text-slate-500">{c.customer_type}</span>
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-slate-700">Suppliers</p>
            {suppliers.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5"
              >
                <span className="font-medium">{s.name}</span>
                {canWriteMasters && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSupplier(s);
                        setSupName(s.name);
                        setSupPhone(s.phone ?? "");
                        setOpenModal("supplier");
                      }}
                      className="rounded p-0.5 text-slate-500 hover:bg-white"
                      title="Edit Supplier"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteSupplier(s)}
                      className="rounded p-0.5 text-rose-600 hover:bg-rose-50"
                      title="Delete Supplier"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-slate-700">Delivery Routes</p>
            {routes.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5"
              >
                <span className="font-medium">{r.name}</span>
                {canWriteMasters && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRoute(r);
                        setRouteCode(r.code);
                        setRouteName(r.name);
                        setDriverName(r.driver_name ?? "");
                        setOpenModal("route");
                      }}
                      className="rounded p-0.5 text-slate-500 hover:bg-white"
                      title="Edit Route"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteRoute(r)}
                      className="rounded p-0.5 text-rose-600 hover:bg-rose-50"
                      title="Delete Route"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </AccordionSection>

      <AccordionSection title="Append-Only Audit Logs" badge={`${auditLogs.length} entries`}>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500">No audit entries yet.</p>
        ) : (
          <div className="space-y-1.5 text-xs">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold">
                    {log.action}
                  </span>
                  <span className="font-mono font-medium">{log.table_name}</span>
                  {log.reason && <span className="text-slate-600">— {log.reason}</span>}
                </div>
                <span className="font-mono text-[11px] text-slate-500">
                  {log.actor_role ?? "SYSTEM"} • {log.occurred_at}
                </span>
              </div>
            ))}
          </div>
        )}
      </AccordionSection>

      {/* Modals */}
      <ClickOpenModal
        open={openModal === "rate"}
        title="Set / Update Product Rate"
        onClose={() => setOpenModal(null)}
      >
        <form onSubmit={submitRate} className="space-y-3">
          <select
            value={rateProdId}
            onChange={(e) => setRateProdId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name} ({fmtMoney(p.currentRate)})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={newRate}
              onChange={(e) => setNewRate(e.target.value)}
              placeholder="Rate ₹"
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
            <input
              type="date"
              value={effDate}
              onChange={(e) => setEffDate(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <input
            type="text"
            value={rateReason}
            onChange={(e) => setRateReason(e.target.value)}
            placeholder="Reason"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Update Rate
          </button>
        </form>
      </ClickOpenModal>

      <ClickOpenModal
        open={openModal === "product"}
        title={editingProduct ? `Edit Product ${editingProduct.code}` : "Add New Product"}
        onClose={() => {
          setEditingProduct(null);
          setOpenModal(null);
        }}
      >
        <form onSubmit={submitProduct} className="space-y-3">
          {!editingProduct && (
            <input
              type="text"
              value={prodCode}
              onChange={(e) => setProdCode(e.target.value)}
              placeholder="Code (e.g., P010)"
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          )}
          <input
            type="text"
            value={prodName}
            onChange={(e) => setProdName(e.target.value)}
            placeholder="Product Name"
            required
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            value={prodRate}
            onChange={(e) => setProdRate(e.target.value)}
            placeholder="Rate ₹"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
          />
          <button
            type="submit"
            className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {editingProduct ? "Update Product" : "Add Product"}
          </button>
        </form>
      </ClickOpenModal>

      <ClickOpenModal
        open={openModal === "customer"}
        title="Add Customer / Shop"
        onClose={() => setOpenModal(null)}
      >
        <form onSubmit={submitCustomer} className="space-y-3">
          <input
            type="text"
            value={custName}
            onChange={(e) => setCustName(e.target.value)}
            placeholder="Customer / Shop Name"
            required
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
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
              <option value="MONTHLY_SUBSCRIBER">MONTHLY</option>
              <option value="SHOP">SHOP</option>
              <option value="WALK_IN">WALK_IN</option>
            </select>
          </div>
          <select
            value={custRouteId}
            onChange={(e) => setCustRouteId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          >
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Add Customer
          </button>
        </form>
      </ClickOpenModal>

      <ClickOpenModal
        open={openModal === "supplier"}
        title={editingSupplier ? `Edit Supplier ${editingSupplier.code}` : "Add Supplier"}
        onClose={() => {
          setEditingSupplier(null);
          setOpenModal(null);
        }}
      >
        <form onSubmit={submitSupplier} className="space-y-3">
          <input
            type="text"
            value={supName}
            onChange={(e) => setSupName(e.target.value)}
            placeholder="Supplier Name"
            required
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            value={supPhone}
            onChange={(e) => setSupPhone(e.target.value)}
            placeholder="Phone"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {editingSupplier ? "Update Supplier" : "Add Supplier"}
          </button>
        </form>
      </ClickOpenModal>

      <ClickOpenModal
        open={openModal === "route"}
        title={editingRoute ? `Edit Route ${editingRoute.code}` : "Add Delivery Route"}
        onClose={() => {
          setEditingRoute(null);
          setOpenModal(null);
        }}
      >
        <form onSubmit={submitRoute} className="space-y-3">
          {!editingRoute && (
            <input
              type="text"
              value={routeCode}
              onChange={(e) => setRouteCode(e.target.value)}
              placeholder="Code (e.g., ROUTE_5)"
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          )}
          <input
            type="text"
            value={routeName}
            onChange={(e) => setRouteName(e.target.value)}
            placeholder="Route Name"
            required
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            value={driverName}
            onChange={(e) => setDriverName(e.target.value)}
            placeholder="Driver Name"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {editingRoute ? "Update Route" : "Add Route"}
          </button>
        </form>
      </ClickOpenModal>
    </div>
  );
}
