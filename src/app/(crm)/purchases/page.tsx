"use client";

import { PurchaseTab } from "@/components/console/PurchaseTab";
import { useCrm } from "@/components/crm/CrmProvider";
import { useSharedTabProps } from "@/components/crm/useSharedTabProps";

export default function PurchasesPage() {
  const crm = useCrm();
  const shared = useSharedTabProps();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Purchases (Direct to Stock IN)</h1>
        <p className="text-xs text-slate-500">
          Multi-item purchases, purchase-to-damage tracking, and remaining Stock In Hand
        </p>
      </div>
      <PurchaseTab
        {...shared}
        purchases={crm.purchases}
        damages={crm.damages}
        tradeSummary={crm.tradeSummary}
      />
    </div>
  );
}

