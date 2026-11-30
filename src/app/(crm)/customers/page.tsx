"use client";

import { CustomersTab } from "@/components/console/CustomersTab";
import { useSharedTabProps } from "@/components/crm/useSharedTabProps";

export default function CustomersPage() {
  const shared = useSharedTabProps();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Customers & Monthly Packages</h1>
        <p className="text-xs text-slate-500">
          Add/edit customers, assign routes, daily packages, pauses, and view Tally period balances
        </p>
      </div>
      <CustomersTab {...shared} />
    </div>
  );
}

