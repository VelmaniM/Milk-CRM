"use client";

import { ExportTab } from "@/components/console/ExportTab";
import { useCrm } from "@/components/crm/CrmProvider";

export default function ExportPage() {
  const crm = useCrm();

  return (
    <div className="space-y-4">
      <div className="mx-auto max-w-2xl">
        <h1 className="text-lg font-bold text-slate-900">Export</h1>
      </div>

      <ExportTab
        today={crm.activeEntryDate}
        token={crm.token}
        onNotify={crm.notify}
      />
    </div>
  );
}
