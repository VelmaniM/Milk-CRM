"use client";

import { ExpensesTab } from "@/components/console/ExpensesTab";
import { useCrm } from "@/components/crm/CrmProvider";
import { useSharedTabProps } from "@/components/crm/useSharedTabProps";

export default function ExpensesPage() {
  const crm = useCrm();
  const shared = useSharedTabProps();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Expenses</h1>
        <p className="text-xs text-slate-500">
          Daily business expenses, payment modes (Cash, GPay, Bank), and category tracking
        </p>
      </div>
      <ExpensesTab
        {...shared}
        expenses={crm.expenses}
      />
    </div>
  );
}
