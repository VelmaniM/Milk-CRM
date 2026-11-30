"use client";

import { SalesTab } from "@/components/console/SalesTab";
import { useCrm } from "@/components/crm/CrmProvider";
import { useSharedTabProps } from "@/components/crm/useSharedTabProps";

export default function SalesPage() {
  const crm = useCrm();
  const shared = useSharedTabProps();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Sales & Collections</h1>
        <p className="text-xs text-slate-500">
          Cash Sales, GPay Sales (Separate), No Cash Received (Credit), and Remaining In Hand Stock
        </p>
      </div>
      <SalesTab {...shared} sales={crm.sales} tradeSummary={crm.tradeSummary} />
    </div>
  );
}

