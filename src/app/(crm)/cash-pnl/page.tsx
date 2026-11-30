"use client";

import { CashPnlTab } from "@/components/console/CashPnlTab";
import { useCrm } from "@/components/crm/CrmProvider";
import { useSharedTabProps } from "@/components/crm/useSharedTabProps";

export default function CashPnlPage() {
  const crm = useCrm();
  const shared = useSharedTabProps();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Cash Closing, Expenses & P&L</h1>
        <p className="text-xs text-slate-500">
          Opening coins carry-forward, GPay separation, locked adjustments, and weighted-avg P&L
        </p>
      </div>
      <CashPnlTab
        {...shared}
        cash={crm.cash}
        expenses={crm.expenses}
        pnl={crm.pnl}
      />
    </div>
  );
}

