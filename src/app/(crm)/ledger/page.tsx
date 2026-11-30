"use client";

import { useRouter } from "next/navigation";
import { TimelineTab } from "@/components/console/TimelineTab";
import { useCrm } from "@/components/crm/CrmProvider";

export default function LedgerPage() {
  const crm = useCrm();
  const router = useRouter();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Day & Month Ledger</h1>
        <p className="text-xs text-slate-500">
          Continuous start-to-end daily stock, purchase, sales, delivery, damage, return & cash flow
        </p>
      </div>
      <TimelineTab
        products={crm.products}
        selectedProductId={crm.timelineProductId}
        onSelectProductId={crm.setTimelineProductId}
        timeline={crm.timeline}
        onDrillDownDate={(dateStr) => {
          crm.drillDownDate(dateStr);
          router.push("/dashboard");
        }}
      />
    </div>
  );
}

