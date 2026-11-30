"use client";

import { DeliveryBillingTab } from "@/components/console/DeliveryBillingTab";
import { useCrm } from "@/components/crm/CrmProvider";
import { useSharedTabProps } from "@/components/crm/useSharedTabProps";

export default function DeliveriesPage() {
  const crm = useCrm();
  const shared = useSharedTabProps();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Delivery Routes & Monthly Billing</h1>
        <p className="text-xs text-slate-500">
          4 delivery routes, Not-Delivered reconciliation, and idempotent monthly invoices
        </p>
      </div>
      <DeliveryBillingTab
        {...shared}
        deliveries={crm.deliveries}
        invoices={crm.invoices}
      />
    </div>
  );
}

