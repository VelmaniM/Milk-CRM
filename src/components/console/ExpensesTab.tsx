"use client";

import React, { useMemo, useState } from "react";
import {
  Banknote,
  Check,
  CreditCard,
  Pencil,
  Plus,
  Receipt,
  Search,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { ClickOpenModal } from "./ClickOpenPanel";
import {
  apiRequest,
  fmtMoney,
  type ExpenseRow,
  type SharedTabProps,
} from "./types";

interface Props extends SharedTabProps {
  expenses: ExpenseRow[];
}

const COMMON_CATEGORIES = [
  "FUEL",
  "SALARY / LABOUR",
  "FEED / FODDER",
  "ICE & COOLING",
  "VEHICLE REPAIR",
  "PACKAGING",
  "ELECTRICITY & POWER",
  "RENT",
  "TEA & SNACKS",
  "MISCELLANEOUS",
];

function categoryColor(cat: string) {
  const c = cat.toUpperCase();
  if (c.includes("FUEL") || c.includes("VEHICLE"))
    return "bg-amber-50 text-amber-800 border-amber-200";
  if (c.includes("SALARY") || c.includes("LABOUR"))
    return "bg-blue-50 text-blue-800 border-blue-200";
  if (c.includes("FEED") || c.includes("FODDER"))
    return "bg-emerald-50 text-emerald-800 border-emerald-200";
  if (c.includes("ICE") || c.includes("COOLING"))
    return "bg-cyan-50 text-cyan-800 border-cyan-200";
  if (c.includes("RENT") || c.includes("POWER") || c.includes("ELEC"))
    return "bg-purple-50 text-purple-800 border-purple-200";
  return "bg-slate-100 text-slate-700 border-slate-200";
}

function modeBadge(mode: string) {
  const m = mode.toUpperCase();
  if (m === "CASH")
    return {
      bg: "bg-emerald-50 text-emerald-700 border-emerald-200",
      icon: Banknote,
    };
  if (m === "GPAY")
    return {
      bg: "bg-blue-50 text-blue-700 border-blue-200",
      icon: Wallet,
    };
  return {
    bg: "bg-purple-50 text-purple-700 border-purple-200",
    icon: CreditCard,
  };
}

export function ExpensesTab({
  today,
  user,
  expenses,
  onNotify,
  onRefresh,
}: Props) {
  const [searchText, setSearchText] = useState("");
  const [modeFilter, setModeFilter] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<string>("");

  // Add Expense form state
  const [expDate, setExpDate] = useState(today);
  const [expCat, setExpCat] = useState("FUEL");
  const [expMode, setExpMode] = useState<"CASH" | "GPAY" | "BANK">("CASH");
  const [expAmt, setExpAmt] = useState("");
  const [expDesc, setExpDesc] = useState("");
  const [savingExp, setSavingExp] = useState(false);

  // Edit Expense modal state
  const [openEditModal, setOpenEditModal] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState(today);
  const [editCat, setEditCat] = useState("FUEL");
  const [editMode, setEditMode] = useState<"CASH" | "GPAY" | "BANK">("CASH");
  const [editAmt, setEditAmt] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const canManageExpenses =
    user.permissions.includes("cash.close") ||
    user.permissions.includes("masters.write");

  // Summary calculations for Today
  const todayExpenses = useMemo(() => {
    return expenses.filter((e) => e.expense_date === today);
  }, [expenses, today]);

  const todayTotal = useMemo(() => {
    return todayExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  }, [todayExpenses]);

  const todayCashTotal = useMemo(() => {
    return todayExpenses
      .filter((e) => e.payment_mode === "CASH")
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  }, [todayExpenses]);

  const todayOnlineTotal = useMemo(() => {
    return todayExpenses
      .filter((e) => e.payment_mode !== "CASH")
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  }, [todayExpenses]);

  // Filtered expense list
  const filteredExpenses = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return expenses.filter((e) => {
      if (modeFilter && e.payment_mode !== modeFilter) return false;
      if (categoryFilter && e.category !== categoryFilter) return false;
      if (
        q &&
        !e.doc_number.toLowerCase().includes(q) &&
        !e.category.toLowerCase().includes(q) &&
        !e.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [expenses, modeFilter, categoryFilter, searchText]);

  // Unique categories for filter
  const allCategories = useMemo(() => {
    const set = new Set(expenses.map((e) => e.category));
    COMMON_CATEGORIES.forEach((c) => set.add(c));
    return Array.from(set).filter(Boolean);
  }, [expenses]);

  // Quick Add Expense handler
  async function submitNewExpense(e: React.FormEvent) {
    e.preventDefault();
    const amtNum = Number(expAmt) || 0;
    if (amtNum <= 0) {
      onNotify("error", "Expense amount must be greater than 0");
      return;
    }
    if (!expDesc.trim()) {
      onNotify("error", "Please provide a description / note for this expense");
      return;
    }

    setSavingExp(true);
    try {
      const res = await apiRequest<{ expense: { docNumber: string; amount: string } }>(
        "/api/expenses",
        {
          method: "POST",
          body: JSON.stringify({
            expenseDate: expDate,
            category: expCat,
            paymentMode: expMode,
            amount: expAmt,
            description: expDesc.trim(),
          }),
        }
      );
      onNotify(
        "success",
        `Expense ${res.expense.docNumber} saved (${expMode} • ${fmtMoney(res.expense.amount)})`
      );
      setExpAmt("");
      setExpDesc("");
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Expense entry failed");
    } finally {
      setSavingExp(false);
    }
  }

  // Open Edit Expense Modal
  function startEditExpense(ex: ExpenseRow) {
    setEditingExpenseId(ex.id);
    setEditDate(ex.expense_date);
    setEditCat(ex.category);
    setEditMode(ex.payment_mode as "CASH" | "GPAY" | "BANK");
    setEditAmt(String(Number(ex.amount) || 0));
    setEditDesc(ex.description);
    setOpenEditModal(true);
  }

  // Save Edit Expense (Supports changing value, or setting 0 to delete)
  async function submitEditExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!editingExpenseId) return;

    const amtNum = Number(editAmt) || 0;

    setSavingEdit(true);
    try {
      if (amtNum <= 0) {
        // User entered 0 -> remove/delete the expense
        await apiRequest(`/api/expenses/${editingExpenseId}`, { method: "DELETE" });
        onNotify("success", "Expense updated to 0 (deleted)");
      } else {
        await apiRequest(`/api/expenses/${editingExpenseId}`, {
          method: "PATCH",
          body: JSON.stringify({
            category: editCat,
            paymentMode: editMode,
            amount: editAmt,
            description: editDesc.trim(),
          }),
        });
        onNotify("success", `Expense updated (${editMode} • ${fmtMoney(editAmt)})`);
      }

      setOpenEditModal(false);
      setEditingExpenseId(null);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Update expense failed");
    } finally {
      setSavingEdit(false);
    }
  }

  // Delete Expense handler
  async function handleDeleteExpense(id: string, docNumber: string) {
    if (!window.confirm(`Delete expense ${docNumber}?`)) return;
    try {
      await apiRequest(`/api/expenses/${id}`, { method: "DELETE" });
      onNotify("success", `Expense ${docNumber} deleted`);
      await onRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "Delete expense failed");
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. Sleek Minimal Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-50 text-rose-700">
              <Receipt className="h-4 w-4" />
            </span>
            <div>
              <span className="text-[10px] uppercase tracking-wide text-slate-400">Today Expenses</span>
              <p className="font-mono text-sm font-bold text-rose-700">{fmtMoney(todayTotal)}</p>
            </div>
          </div>
          <div className="h-6 w-px bg-slate-200 hidden sm:block" />
          <div>
            <span className="text-[10px] uppercase tracking-wide text-slate-400">Cash Out</span>
            <p className="font-mono text-sm font-bold text-slate-900">{fmtMoney(todayCashTotal)}</p>
          </div>
          <div className="h-6 w-px bg-slate-200 hidden sm:block" />
          <div>
            <span className="text-[10px] uppercase tracking-wide text-slate-400">GPay / Bank Out</span>
            <p className="font-mono text-sm font-bold text-slate-900">{fmtMoney(todayOnlineTotal)}</p>
          </div>
          <div className="h-6 w-px bg-slate-200 hidden sm:block" />
          <div>
            <span className="text-[10px] uppercase tracking-wide text-slate-400">Entries Today</span>
            <p className="font-mono text-sm font-bold text-slate-700">
              {todayExpenses.length} {todayExpenses.length === 1 ? "item" : "items"}
            </p>
          </div>
        </div>
      </div>

      {/* 2. Direct Add Expense Card */}
      {canManageExpenses && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-rose-50 text-rose-600">
                <Plus className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-xs font-semibold text-slate-900">Record New Expense</h2>
            </div>
            <span className="font-mono text-xs text-slate-500">Date: {today}</span>
          </div>

          <form onSubmit={submitNewExpense} className="space-y-3">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Date
                </label>
                <input
                  type="date"
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Category
                </label>
                <input
                  type="text"
                  list="expense-categories"
                  value={expCat}
                  onChange={(e) => setExpCat(e.target.value)}
                  placeholder="e.g. FUEL"
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold uppercase text-slate-900 focus:border-rose-500 focus:outline-none"
                />
                <datalist id="expense-categories">
                  {COMMON_CATEGORIES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Payment Mode
                </label>
                <select
                  value={expMode}
                  onChange={(e) => setExpMode(e.target.value as "CASH" | "GPAY" | "BANK")}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-rose-500 focus:outline-none"
                >
                  <option value="CASH">CASH (Physical Drawer)</option>
                  <option value="GPAY">GPAY (UPI Online)</option>
                  <option value="BANK">BANK (NEFT / IMPS)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Amount ₹
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder="0.00"
                  value={expAmt}
                  onChange={(e) => setExpAmt(e.target.value)}
                  required
                  className="w-full rounded-lg border border-rose-300 bg-rose-50/40 px-2.5 py-1.5 font-mono text-xs font-bold text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Description / Note
                </label>
                <input
                  type="text"
                  placeholder="e.g. Diesel for van"
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
              {/* Quick Category Chips */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-[11px] text-slate-400">Quick:</span>
                {["FUEL", "SALARY / LABOUR", "FEED / FODDER", "ICE & COOLING", "VEHICLE REPAIR"].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setExpCat(c)}
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                      expCat === c
                        ? "border-rose-300 bg-rose-50 text-rose-700"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={savingExp || !expAmt || !expDesc.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Check className="h-3.5 w-3.5" />
                {savingExp ? "Saving..." : `Save Expense (${fmtMoney(expAmt || 0)})`}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* 3. Today's Added Expenses (Quick Re-edit Bar) */}
      {todayExpenses.length > 0 && (
        <section className="rounded-2xl border border-rose-200/80 bg-gradient-to-r from-rose-50/70 via-white to-rose-50/40 p-3.5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-100 pb-2">
            <div className="flex items-center gap-2">
              <span className="flex h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
              <h3 className="text-xs font-semibold text-rose-950">
                Today&apos;s Expenses ({todayExpenses.length}{" "}
                {todayExpenses.length === 1 ? "entry" : "entries"})
              </h3>
              <span className="text-[11px] text-slate-500">Click &quot;Edit&quot; to change or set to 0</span>
            </div>
            <div className="text-xs font-medium text-rose-900">
              Total Today:{" "}
              <span className="font-mono font-bold text-rose-700">
                {fmtMoney(todayTotal)}
              </span>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-2">
            {todayExpenses.map((ex) => {
              const mode = modeBadge(ex.payment_mode);
              const ModeIcon = mode.icon;
              return (
                <div
                  key={ex.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs shadow-2xs hover:border-rose-300 transition"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 font-medium">
                      <span className="font-mono font-semibold text-slate-900">{ex.doc_number}</span>
                      <span className="text-slate-300">•</span>
                      <span
                        className={`rounded-full border px-1.5 py-0.2 text-[10px] font-bold ${categoryColor(
                          ex.category
                        )}`}
                      >
                        {ex.category}
                      </span>
                      <span className="text-slate-300">•</span>
                      <span className="font-mono font-bold text-rose-700">
                        {fmtMoney(ex.amount)}
                      </span>
                      <span className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.2 text-[9px] font-semibold ${mode.bg}`}>
                        <ModeIcon className="h-2.5 w-2.5" />
                        {ex.payment_mode}
                      </span>
                    </div>
                    {ex.description && (
                      <div className="text-[11px] text-slate-600 truncate max-w-xs">
                        {ex.description}
                      </div>
                    )}
                  </div>
                  {canManageExpenses && (
                    <div className="ml-1 flex items-center gap-1 border-l border-slate-200 pl-2">
                      <button
                        type="button"
                        onClick={() => startEditExpense(ex)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 transition shadow-2xs"
                        title={`Re-edit ${ex.doc_number}`}
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteExpense(ex.id, ex.doc_number)}
                        className="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100 transition shadow-2xs"
                        title={`Delete ${ex.doc_number}`}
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

      {/* 4. Main Expenses Register */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* Header & Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Receipt className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-sm font-semibold text-slate-900">Expenses Register</h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
              {filteredExpenses.length} entries
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search description / doc..."
                className="w-48 rounded-lg border border-slate-300 bg-white py-1.5 pr-7 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none sm:w-56"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText("")}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-rose-500 focus:outline-none"
            >
              <option value="">All Categories ({allCategories.length})</option>
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-rose-500 focus:outline-none"
            >
              <option value="">All Modes (Cash/GPay/Bank)</option>
              <option value="CASH">CASH</option>
              <option value="GPAY">GPAY</option>
              <option value="BANK">BANK</option>
            </select>
          </div>
        </div>

        {/* Expenses Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/40 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2.5 pr-3 pl-4">Doc #</th>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Payment Mode</th>
                <th className="py-2.5 px-3">Description</th>
                <th className="py-2.5 px-3 text-right">Amount ₹</th>
                <th className="py-2.5 pr-4 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                    No matching expenses found.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((ex) => {
                  const mode = modeBadge(ex.payment_mode);
                  const ModeIcon = mode.icon;
                  return (
                    <tr key={ex.id} className="transition hover:bg-slate-50/80">
                      <td className="py-2.5 pr-3 pl-4 font-mono font-semibold text-slate-800">
                        {ex.doc_number}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{ex.expense_date}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${categoryColor(
                            ex.category
                          )}`}
                        >
                          {ex.category}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium ${mode.bg}`}
                        >
                          <ModeIcon className="h-3 w-3" />
                          {ex.payment_mode}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">{ex.description}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-700">
                        {fmtMoney(ex.amount)}
                      </td>
                      <td className="py-2.5 pr-4 pl-3 text-right">
                        {canManageExpenses && (
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => startEditExpense(ex)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 shadow-2xs hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 transition"
                              title="Edit Expense"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteExpense(ex.id, ex.doc_number)}
                              className="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50 p-1 text-rose-700 shadow-2xs hover:bg-rose-100 transition"
                              title="Delete Expense"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Click-to-Open Modal: Edit Expense */}
      <ClickOpenModal
        open={openEditModal}
        title="Edit Expense Entry"
        onClose={() => {
          setEditingExpenseId(null);
          setOpenEditModal(false);
        }}
      >
        <form onSubmit={submitEditExpense} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Date</label>
              <input
                type="date"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
              <input
                type="text"
                list="edit-categories"
                value={editCat}
                onChange={(e) => setEditCat(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold uppercase"
              />
              <datalist id="edit-categories">
                {COMMON_CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Payment Mode</label>
              <select
                value={editMode}
                onChange={(e) => setEditMode(e.target.value as "CASH" | "GPAY" | "BANK")}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="CASH">CASH (Physical Drawer)</option>
                <option value="GPAY">GPAY (UPI Online)</option>
                <option value="BANK">BANK (NEFT / IMPS)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Amount ₹ <span className="font-normal text-slate-400">(0 to remove)</span>
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={editAmt}
                onChange={(e) => setEditAmt(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs font-bold"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Description / Note</label>
            <input
              type="text"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={savingEdit}
            className="w-full rounded-lg bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
          >
            {savingEdit
              ? "Saving..."
              : Number(editAmt) === 0
              ? "Update Expense (Remove / Set to 0)"
              : `Update Expense (${fmtMoney(editAmt)})`}
          </button>
        </form>
      </ClickOpenModal>
    </div>
  );
}
