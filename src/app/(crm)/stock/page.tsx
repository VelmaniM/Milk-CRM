"use client";

import { StockAndCategoriesTab } from "@/components/console/StockAndCategoriesTab";
import { useCrm } from "@/components/crm/CrmProvider";
import { useSharedTabProps } from "@/components/crm/useSharedTabProps";

export default function StockPage() {
  const crm = useCrm();
  const shared = useSharedTabProps();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Stock &amp; Inventory</h1>
        <p className="text-xs text-slate-500">
          View In-Hand stock across products, enter + Add / − Less quantities directly, and track category movements
        </p>
      </div>
      <StockAndCategoriesTab {...shared} stock={crm.stock} movements={crm.movements} />
    </div>
  );
}

