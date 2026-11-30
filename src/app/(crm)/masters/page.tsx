"use client";

import { MastersAuditTab } from "@/components/console/MastersAuditTab";
import { useCrm } from "@/components/crm/CrmProvider";
import { useSharedTabProps } from "@/components/crm/useSharedTabProps";

export default function MastersPage() {
  const crm = useCrm();
  const shared = useSharedTabProps();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Masters & Audit Logs</h1>
        <p className="text-xs text-slate-500">
          Manage products, rates, customers, suppliers, routes, and inspect append-only audit logs
        </p>
      </div>
      <MastersAuditTab {...shared} auditLogs={crm.auditLogs} />
    </div>
  );
}

