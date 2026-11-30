"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCrm } from "@/components/crm/CrmProvider";

export default function RootRedirectPage() {
  const crm = useCrm();
  const router = useRouter();

  useEffect(() => {
    if (!crm.booted) return;
    router.replace(crm.user ? "/dashboard" : "/login");
  }, [crm.booted, crm.user, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 text-xs text-slate-500">
      Loading MILKFLOW CRM...
    </div>
  );
}
