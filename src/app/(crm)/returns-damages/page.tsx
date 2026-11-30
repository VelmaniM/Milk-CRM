"use client";

import { ReturnsDamagesTab } from "@/components/console/ReturnsDamagesTab";
import { useCrm } from "@/components/crm/CrmProvider";
import { useSharedTabProps } from "@/components/crm/useSharedTabProps";

export default function ReturnsDamagesPage() {
  const crm = useCrm();
  const shared = useSharedTabProps();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Damages & Customer Returns</h1>
        <p className="text-xs text-slate-500">
          Duplicate-guarded damages and multi-step return inspection & restock approval
        </p>
      </div>
      <ReturnsDamagesTab
        {...shared}
        returns={crm.returnsList}
        damages={crm.damages}
      />
    </div>
  );
}

