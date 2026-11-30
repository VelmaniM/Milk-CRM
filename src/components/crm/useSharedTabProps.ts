"use client";

import type { SharedTabProps } from "@/components/console/types";
import { useCrm } from "./CrmProvider";

export function useSharedTabProps(): SharedTabProps {
  const crm = useCrm();
  return {
    today: crm.activeEntryDate,
    user: crm.user!,
    routes: crm.routes,
    products: crm.products,
    categories: crm.categories,
    customers: crm.customers,
    suppliers: crm.suppliers,
    onNotify: crm.notify,
    onRefresh: () => crm.refreshAll(),
  };
}

