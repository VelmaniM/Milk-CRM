"use client";

import React, { useState } from "react";
import { Lock, Pencil, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { AccordionSection, ClickOpenModal } from "./ClickOpenPanel";
import {
  apiRequest,
  fmtMoney,
  type CashSummary,
  type ExpenseRow,
  type PnlReport,
  type SharedTabProps,
} from "./types";

interface Props extends SharedTabProps {
  cash: CashSummary | null;
  expenses: ExpenseRow[];
  pnl: PnlReport | null;
}

export function CashPnlTab({
  today,
  user,
  cash,
  expenses,
  pnl,
  onNotify,
  onRefresh,
}: Props) {
  const [openExpenseModal, setOpenExpenseModal] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [openCloseModal, setOpenCloseModal] = useState(false);
  const [openAdjModal, setOpenAdjModal] = useState(false);

  const [expDate, setExpDate] = useState(today);
  const [expCat, setExpCat] = useState("FUEL");
  const [expMode, setExpMode] = useState<"CASH" | "GPAY" | "BANK">("CASH");
  const [expAmt, setExpAmt] = useState("100");
  const [expDesc, setExpDesc] = useState("");
  const [savingExp, setSavingExp] = useState(false);

  const [closeDate, setCloseDate] = useState(today);
  const [actualCash, setActualCash] = useState("0");
  const [closeNotes, setCloseNotes] = useState("");
  const [closingCash, setClosingCash] = useState(false);

  const [adjDate, setAdjDate] = useState(today);
  const [adjDelta, setAdjDelta] = useState("0");
  const [adjReason, setAdjReason] = useState("");
  const [savingAdj, setSavingAdj] = useState(false);

  const canCloseCash = user.permissions.includes("cash.close");
  const canAdjustCash = user.permissions.includes("cash.adjust");

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    setSavingExp(true);
    try {
      if (editingExpenseId) {
        await apiRequest(`/api/expenses/${editingExpenseId}`, {
          method: "PATCH",
          body: JSON.stringify({
            category: expCat,
            paymentMode: expMode,
            amount: expAmt,
            description: expDesc,
          }),
        });
        onNotify("success", `Expense updated`);
      } else {
        const res = await apiRequest<{ expense: { docNumber: string; amount: string } }>(
          "/api/expenses",
          {
            method: "POST",
            body: JSON.stringify({
              expenseDate: expDate,
              category: expCat,
              paymentMode: expMode,
              amount: expAmt,
              description: expDesc,
            }),
          }
        );
        onNotify("success", `Expense ${res.expense.docNumber} saved (${fmtMoney(res.expense.amount)})`);
      }
      setExpDesc("");
      setEditingExpenseId(null);
      setOpenExpenseModal(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Expense entry failed");
    } finally {
      setSavingExp(false);
    }
  }

  function startEditExpense(ex: ExpenseRow) {
    setEditingExpenseId(ex.id);
    setExpDate(ex.expense_date);
    setExpCat(ex.category);
    setExpMode(ex.payment_mode as "CASH" | "GPAY" | "BANK");
    setExpAmt(String(Number(ex.amount) || 0));
    setExpDesc(ex.description);
    setOpenExpenseModal(true);
  }

  async function handleDeleteExpense(id: string) {
    if (!window.confirm("Delete this expense?")) return;
    try {
      await apiRequest(`/api/expenses/${id}`, { method: "DELETE" });
      onNotify("success", "Expense deleted");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete expense failed");
    }
  }

  async function submitCloseCash(e: React.FormEvent) {
    e.preventDefault();
    setClosingCash(true);
    try {
      const res = await apiRequest<{ closing: CashSummary }>("/api/cash/close", {
        method: "POST",
        body: JSON.stringify({
          closingDate: closeDate,
          actualCashInHand: actualCash,
          notes: closeNotes,
        }),
      });
      onNotify(
        "success",
        `Cash closed (${res.closing.varianceStatus ?? "LOCKED"}: diff ₹${res.closing.difference ?? "0.00"})`
      );
      setCloseNotes("");
      setOpenCloseModal(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Cash closing failed");
    } finally {
      setClosingCash(false);
    }
  }

  async function submitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    setSavingAdj(true);
    try {
      const res = await apiRequest<{ adjustmentDocNumber: string; recomputedLaterDates: string[] }>(
        "/api/cash/adjustments",
        {
          method: "POST",
          body: JSON.stringify({
            closingDate: adjDate,
            adjustmentDelta: adjDelta,
            reason: adjReason,
          }),
        }
      );
      onNotify(
        "success",
        `Adjustment ${res.adjustmentDocNumber} applied (recomputed ${res.recomputedLaterDates.length} later day(s))`
      );
      setAdjReason("");
      setOpenAdjModal(false);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Adjustment failed");
    } finally {
      setSavingAdj(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Cash Reconciliation, Expenses & Weighted-Avg P&L
          </h2>
          <p className="text-xs text-slate-500">
            Click a button to add expense, close daily cash, or post an adjustment
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCloseCash && (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditingExpenseId(null);
                  setExpDate(today);
                  setExpDesc("");
                  setOpenExpenseModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Expense
              </button>
              <button
                type="button"
                onClick={() => {
                  setCloseDate(today);
                  setOpenCloseModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Lock className="h-3.5 w-3.5" />
                Close Daily Cash
              </button>
            </>
          )}
          {canAdjustCash && (
            <button
              type="button"
              onClick={() => {
                setAdjDate(today);
                setOpenAdjModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Cash Adjustment
            </button>
          )}
        </div>
      </div>

      {/* Daily Cash Summary Cards */}
      {cash && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <p className="text-[11px] text-slate-500">Opening Coins</p>
            <p className="mt-1 font-mono text-base font-bold">{fmtMoney(cash.openingCoins)}</p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-white p-3 shadow-sm">
            <p className="text-[11px] text-slate-500">Cash Sales</p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-700">
              {fmtMoney(cash.cashReceipts)}
            </p>
          </div>
          <div className="rounded-2xl border border-rose-200 bg-white p-3 shadow-sm">
            <p className="text-[11px] text-slate-500">Cash Expenses</p>
            <p className="mt-1 font-mono text-base font-bold text-rose-700">
              {fmtMoney(cash.cashExpenses)}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <p className="text-[11px] text-slate-500">Expected Cash</p>
            <p className="mt-1 font-mono text-base font-bold">{fmtMoney(cash.expectedClosing)}</p>
          </div>
          <div className="rounded-2xl border border-sky-200 bg-white p-3 shadow-sm">
            <p className="text-[11px] text-slate-500">GPay (Separate)</p>
            <p className="mt-1 font-mono text-base font-bold text-sky-700">
              {fmtMoney(cash.gpayTotal)}
            </p>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-white p-3 shadow-sm">
            <p className="text-[11px] text-slate-500">No Cash Received</p>
            <p className="mt-1 font-mono text-base font-bold text-amber-700">
              {fmtMoney(cash.notReceived)}
            </p>
          </div>
        </div>
      )}

      {/* P&L Report */}
      {pnl && (
        <AccordionSection
          title={`Profit & Loss (${pnl.period.fromDate} to ${pnl.period.toDate})`}
          badge={`Projected: ${fmtMoney(pnl.combinedProjectedNetProfit)}`}
          defaultOpen
        >
          <div className="grid gap-4 md:grid-cols-2 text-xs">
            <div className="rounded-xl bg-emerald-50 p-3">
              <p className="mb-2 font-semibold text-emerald-900">Finalized P&L</p>
              <dl className="space-y-1">
                <div className="flex justify-between">
                  <dt>Gross Sales</dt>
                  <dd className="font-mono">{fmtMoney(pnl.finalized.grossSales)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>- Approved Returns</dt>
                  <dd className="font-mono">{fmtMoney(pnl.finalized.returns)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>- Weighted-Avg COGS</dt>
                  <dd className="font-mono">{fmtMoney(pnl.finalized.cogs)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>- Damage Loss</dt>
                  <dd className="font-mono">{fmtMoney(pnl.finalized.damageLoss)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>- Operating Expenses</dt>
                  <dd className="font-mono">{fmtMoney(pnl.finalized.operatingExpenses)}</dd>
                </div>
                <div className="flex justify-between border-t border-emerald-200 pt-1 font-bold">
                  <dt>Net Profit (Finalized)</dt>
                  <dd className="font-mono">{fmtMoney(pnl.finalized.netProfit)}</dd>
                </div>
              </dl>
            </div>
            <div className="rounded-xl bg-amber-50 p-3">
              <p className="mb-2 font-semibold text-amber-900">Estimated (Draft / Uninvoiced)</p>
              <dl className="space-y-1">
                <div className="flex justify-between">
                  <dt>Pending Sales</dt>
                  <dd className="font-mono">{fmtMoney(pnl.estimated.pendingSales)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>- Pending Returns</dt>
                  <dd className="font-mono">{fmtMoney(pnl.estimated.pendingReturns)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>- Estimated COGS</dt>
                  <dd className="font-mono">{fmtMoney(pnl.estimated.estimatedCogs)}</dd>
                </div>
                <div className="flex justify-between border-t border-amber-200 pt-1 font-bold">
                  <dt>Combined Projected Net Profit</dt>
                  <dd className="font-mono">{fmtMoney(pnl.combinedProjectedNetProfit)}</dd>
                </div>
              </dl>
            </div>
          </div>
        </AccordionSection>
      )}

      {/* Recent Expenses */}
      <AccordionSection title="Expenses Register" badge={`${expenses.length} items`}>
        {expenses.length === 0 ? (
          <p className="text-xs text-slate-500">No expenses recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pr-2">Doc</th>
                  <th className="py-1.5 pr-2">Date</th>
                  <th className="py-1.5 pr-2">Category</th>
                  <th className="py-1.5 pr-2">Mode</th>
                  <th className="py-1.5 pr-2">Description</th>
                  <th className="py-1.5 pr-2 text-right">Amount</th>
                  <th className="py-1.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((ex) => (
                  <tr key={ex.id} className="border-b border-slate-100 last:border-none">
                    <td className="py-1.5 pr-2 font-mono">{ex.doc_number}</td>
                    <td className="py-1.5 pr-2 font-mono">{ex.expense_date}</td>
                    <td className="py-1.5 pr-2">{ex.category}</td>
                    <td className="py-1.5 pr-2 font-mono">{ex.payment_mode}</td>
                    <td className="py-1.5 pr-2">{ex.description}</td>
                    <td className="py-1.5 pr-2 text-right font-mono font-semibold">
                      {fmtMoney(ex.amount)}
                    </td>
                    <td className="py-1.5 text-right space-x-1">
                      {canCloseCash && (
                        <>
                          <button
                            type="button"
                            onClick={() => startEditExpense(ex)}
                            className="inline-flex items-center rounded border border-slate-300 px-1.5 py-0.5 text-[11px] hover:bg-slate-100"
                            title="Edit Expense"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteExpense(ex.id)}
                            className="inline-flex items-center rounded border border-rose-200 px-1.5 py-0.5 text-[11px] text-rose-700 hover:bg-rose-50"
                            title="Delete Expense"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AccordionSection>

      {/* Modals */}
      <ClickOpenModal
        open={openExpenseModal}
        title={editingExpenseId ? "Edit Operating Expense" : "Add Operating Expense"}
        onClose={() => {
          setEditingExpenseId(null);
          setOpenExpenseModal(false);
        }}
      >
        <form onSubmit={submitExpense} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={expDate}
              onChange={(e) => setExpDate(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <select
              value={expMode}
              onChange={(e) => setExpMode(e.target.value as "CASH" | "GPAY" | "BANK")}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="CASH">CASH</option>
              <option value="GPAY">GPAY</option>
              <option value="BANK">BANK</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={expCat}
              onChange={(e) => setExpCat(e.target.value)}
              placeholder="FUEL / ICE / SALARY"
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              value={expAmt}
              onChange={(e) => setExpAmt(e.target.value)}
              placeholder="100.00"
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <input
            type="text"
            value={expDesc}
            onChange={(e) => setExpDesc(e.target.value)}
            placeholder="Description"
            required
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={savingExp}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {savingExp ? "Saving..." : "Record Expense"}
          </button>
        </form>
      </ClickOpenModal>

      <ClickOpenModal
        open={openCloseModal}
        title="Close & Lock Daily Cash"
        onClose={() => setOpenCloseModal(false)}
      >
        <form onSubmit={submitCloseCash} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={closeDate}
              onChange={(e) => setCloseDate(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              value={actualCash}
              onChange={(e) => setActualCash(e.target.value)}
              placeholder="Actual Cash ₹"
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <input
            type="text"
            value={closeNotes}
            onChange={(e) => setCloseNotes(e.target.value)}
            placeholder="Drawer count notes"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={closingCash}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {closingCash ? "Closing..." : "Close & Lock Day"}
          </button>
        </form>
      </ClickOpenModal>

      <ClickOpenModal
        open={openAdjModal}
        title="Authorized Cash Adjustment (Locked Day)"
        onClose={() => setOpenAdjModal(false)}
      >
        <form onSubmit={submitAdjustment} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={adjDate}
              onChange={(e) => setAdjDate(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              value={adjDelta}
              onChange={(e) => setAdjDelta(e.target.value)}
              placeholder="+50.00 or -20.00"
              required
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <input
            type="text"
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            placeholder="Mandatory audit reason"
            required
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={savingAdj}
            className="w-full rounded-lg bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            {savingAdj ? "Recomputing..." : "Post Adjustment & Recompute"}
          </button>
        </form>
      </ClickOpenModal>
    </div>
  );
}
