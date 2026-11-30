"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type {
  AuditRow,
  CashSummary,
  CategoryRow,
  CustomerRow,
  DamageRow,
  DeliveryRow,
  ExpenseRow,
  InvoiceRow,
  MovementRow,
  PnlReport,
  ProductRow,
  PurchaseRow,
  ReturnRow,
  RouteRow,
  SaleRow,
  StockRow,
  SupplierRow,
  TimelineReport,
  TradeSummary,
  UserInfo,
} from "@/components/console/types";

export type PeriodMode = "DAY" | "MONTH" | "RANGE";

const SYNC_CHANNEL = "milkflow_crm_sync";

function monthBounds(monthStr: string): { from: string; to: string } {
  const [y, m] = monthStr.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${monthStr}-01`,
    to: `${monthStr}-${String(last).padStart(2, "0")}`,
  };
}

interface SyncPayload {
  authenticated?: boolean;
  health?: { istToday: string; financialYear: string };
  user: UserInfo | null;
  routes?: RouteRow[];
  products?: ProductRow[];
  categories?: CategoryRow[];
  customers?: CustomerRow[];
  suppliers?: SupplierRow[];
  stock?: StockRow[];
  movements?: MovementRow[];
  purchases?: PurchaseRow[];
  sales?: SaleRow[];
  tradeSummary?: TradeSummary | null;
  timeline?: TimelineReport | null;
  deliveries?: DeliveryRow[];
  invoices?: InvoiceRow[];
  returns?: ReturnRow[];
  damages?: DamageRow[];
  expenses?: ExpenseRow[];
  cash?: CashSummary | null;
  pnl?: PnlReport | null;
  auditLogs?: AuditRow[];
}

interface CrmContextValue {
  booted: boolean;
  token: string;
  user: UserInfo | null;
  health: { istToday: string; financialYear: string } | null;
  periodMode: PeriodMode;
  setPeriodMode: (m: PeriodMode) => void;
  selectedDate: string;
  setSelectedDate: (d: string) => void;
  selectedMonth: string;
  setSelectedMonth: (m: string) => void;
  customFrom: string;
  setCustomFrom: (d: string) => void;
  customTo: string;
  setCustomTo: (d: string) => void;
  fromDate: string;
  toDate: string;
  activeEntryDate: string;
  timelineProductId: string;
  setTimelineProductId: (id: string) => void;
  toast: { kind: "success" | "error"; msg: string } | null;
  clearToast: () => void;
  notify: (kind: "success" | "error", msg: string) => void;
  routes: RouteRow[];
  products: ProductRow[];
  categories: CategoryRow[];
  customers: CustomerRow[];
  suppliers: SupplierRow[];
  stock: StockRow[];
  movements: MovementRow[];
  purchases: PurchaseRow[];
  sales: SaleRow[];
  tradeSummary: TradeSummary | null;
  timeline: TimelineReport | null;
  deliveries: DeliveryRow[];
  invoices: InvoiceRow[];
  returnsList: ReturnRow[];
  damages: DamageRow[];
  expenses: ExpenseRow[];
  cash: CashSummary | null;
  pnl: PnlReport | null;
  auditLogs: AuditRow[];
  refreshAll: (authToken?: string, silent?: boolean) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  drillDownDate: (dateStr: string) => void;
  stepPeriod: (delta: number) => void;
  goToToday: () => void;
}

const CrmContext = createContext<CrmContextValue | null>(null);

export function CrmProvider({ children }: { children: React.ReactNode }) {
  const [booted, setBooted] = useState(false);
  const [token, setToken] = useState("");
  const [user, setUser] = useState<UserInfo | null>(null);
  const [health, setHealth] = useState<{ istToday: string; financialYear: string } | null>(null);

  const [periodMode, setPeriodMode] = useState<PeriodMode>("DAY");
  const [selectedDate, setSelectedDate] = useState("2026-11-12");
  const [selectedMonth, setSelectedMonth] = useState("2026-11");
  const [customFrom, setCustomFrom] = useState("2026-11-01");
  const [customTo, setCustomTo] = useState("2026-11-30");

  const syncedInitialDateRef = useRef(false);
  const skipNextAutoRefreshRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const lastSyncAtRef = useRef(0);

  const [timelineProductId, setTimelineProductId] = useState("");
  const [toast, setToast] = useState<{ kind: "success" | "error"; msg: string } | null>(null);

  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [tradeSummary, setTradeSummary] = useState<TradeSummary | null>(null);
  const [timeline, setTimeline] = useState<TimelineReport | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [returnsList, setReturnsList] = useState<ReturnRow[]>([]);
  const [damages, setDamages] = useState<DamageRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [cash, setCash] = useState<CashSummary | null>(null);
  const [pnl, setPnl] = useState<PnlReport | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);

  const { fromDate, toDate } = useMemo(() => {
    if (periodMode === "DAY") {
      return { fromDate: selectedDate, toDate: selectedDate };
    }
    if (periodMode === "MONTH") {
      const b = monthBounds(selectedMonth);
      return { fromDate: b.from, toDate: b.to };
    }
    return {
      fromDate: customFrom <= customTo ? customFrom : customTo,
      toDate: customTo >= customFrom ? customTo : customFrom,
    };
  }, [periodMode, selectedDate, selectedMonth, customFrom, customTo]);

  const notify = useCallback((kind: "success" | "error", msg: string) => {
    setToast({ kind, msg });
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const applySyncPayload = useCallback((data: SyncPayload) => {
    if (data.health) {
      setHealth({ istToday: data.health.istToday, financialYear: data.health.financialYear });
    }
    if (!data.user) {
      setUser(null);
      setBooted(true);
      return;
    }

    setUser(data.user);
    setRoutes(data.routes ?? []);
    setProducts(data.products ?? []);
    setCategories(data.categories ?? []);
    setCustomers(data.customers ?? []);
    setSuppliers(data.suppliers ?? []);
    setStock(data.stock ?? []);
    setMovements(data.movements ?? []);
    setPurchases(data.purchases ?? []);
    setSales(data.sales ?? []);
    setTradeSummary(data.tradeSummary ?? null);
    setTimeline(data.timeline ?? null);
    setDeliveries(data.deliveries ?? []);
    setInvoices(data.invoices ?? []);
    setReturnsList(data.returns ?? []);
    setDamages(data.damages ?? []);
    setExpenses(data.expenses ?? []);
    setCash(data.cash ?? null);
    setPnl(data.pnl ?? null);
    setAuditLogs(data.auditLogs ?? []);
    setBooted(true);
  }, []);

  const refreshAll = useCallback(
    async (authToken?: string, silent = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const activeTok = authToken ?? token;
      const headers: HeadersInit = activeTok ? { Authorization: `Bearer ${activeTok}` } : {};

      try {
        let effectiveFrom = fromDate;
        let effectiveTo = toDate;

        // On initial boot, align DAY filter with server IST date cleanly in one pass
        const buildQuery = (f: string, t: string) => {
          const qs = new URLSearchParams({ from: f, to: t, date: t });
          if (timelineProductId) qs.set("productId", timelineProductId);
          return `/api/crm/sync?${qs.toString()}`;
        };

        let res = await fetch(buildQuery(effectiveFrom, effectiveTo), {
          headers,
          signal: controller.signal,
        });
        if (!res.ok) {
          setBooted(true);
          return;
        }

        let data = (await res.json()) as SyncPayload;
        if (controller.signal.aborted) return;

        if (!syncedInitialDateRef.current && data.health?.istToday) {
          syncedInitialDateRef.current = true;
          const serverToday = data.health.istToday;
          if (serverToday !== selectedDate) {
            skipNextAutoRefreshRef.current = true;
            setSelectedDate(serverToday);
            setSelectedMonth(serverToday.slice(0, 7));

            if (periodMode === "DAY" && data.user) {
              effectiveFrom = serverToday;
              effectiveTo = serverToday;
              res = await fetch(buildQuery(effectiveFrom, effectiveTo), {
                headers,
                signal: controller.signal,
              });
              if (controller.signal.aborted) return;
              if (res.ok) {
                data = (await res.json()) as SyncPayload;
              }
            }
          }
        }

        lastSyncAtRef.current = Date.now();
        applySyncPayload(data);

        // Broadcast fresh mutations across open browser tabs for multi-tab harmony
        if (!silent && typeof BroadcastChannel !== "undefined" && data.user) {
          try {
            const ch = new BroadcastChannel(SYNC_CHANNEL);
            ch.postMessage({ type: "REFRESHED", at: lastSyncAtRef.current });
            ch.close();
          } catch {
            // Ignore restricted BroadcastChannel environments
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setBooted(true);
      }
    },
    [token, fromDate, toDate, timelineProductId, periodMode, selectedDate, applySyncPayload]
  );

  useEffect(() => {
    if (skipNextAutoRefreshRef.current) {
      skipNextAutoRefreshRef.current = false;
      return;
    }
    void refreshAll(undefined, true);
  }, [refreshAll]);

  // Keep multiple open tabs/windows and returning devices synced smoothly
  useEffect(() => {
    if (typeof window === "undefined") return;

    const onVisibility = () => {
      if (document.visibilityState === "visible" && Date.now() - lastSyncAtRef.current > 5000) {
        void refreshAll(undefined, true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(SYNC_CHANNEL);
        channel.onmessage = () => {
          if (Date.now() - lastSyncAtRef.current > 500) {
            void refreshAll(undefined, true);
          }
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      channel?.close();
    };
  }, [refreshAll]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Invalid email or password");
      }
      setToken(data.token);
      await refreshAll(data.token);
    },
    [refreshAll]
  );

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setToken("");
    setUser(null);
    setToast(null);
  }, []);

  const drillDownDate = useCallback((dateStr: string) => {
    setPeriodMode("DAY");
    setSelectedDate(dateStr);
    setToast({ kind: "success", msg: `Filtered to Day: ${dateStr}` });
  }, []);

  const stepPeriod = useCallback(
    (delta: number) => {
      if (periodMode === "DAY") {
        const [y, m, d] = selectedDate.split("-").map(Number);
        const next = new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
        setSelectedDate(next);
      } else if (periodMode === "MONTH") {
        const [y, m] = selectedMonth.split("-").map(Number);
        const next = new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
        setSelectedMonth(next);
      }
    },
    [periodMode, selectedDate, selectedMonth]
  );

  const goToToday = useCallback(() => {
    const todayStr = health?.istToday ?? "2026-11-12";
    setPeriodMode("DAY");
    setSelectedDate(todayStr);
    setSelectedMonth(todayStr.slice(0, 7));
  }, [health?.istToday]);

  const activeEntryDate = periodMode === "DAY" ? selectedDate : health?.istToday ?? "2026-11-12";

  const contextValue = useMemo<CrmContextValue>(
    () => ({
      booted,
      token,
      user,
      health,
      periodMode,
      setPeriodMode,
      selectedDate,
      setSelectedDate,
      selectedMonth,
      setSelectedMonth,
      customFrom,
      setCustomFrom,
      customTo,
      setCustomTo,
      fromDate,
      toDate,
      activeEntryDate,
      timelineProductId,
      setTimelineProductId,
      toast,
      clearToast,
      notify,
      routes,
      products,
      categories,
      customers,
      suppliers,
      stock,
      movements,
      purchases,
      sales,
      tradeSummary,
      timeline,
      deliveries,
      invoices,
      returnsList,
      damages,
      expenses,
      cash,
      pnl,
      auditLogs,
      refreshAll,
      login,
      logout,
      drillDownDate,
      stepPeriod,
      goToToday,
    }),
    [
      booted,
      token,
      user,
      health,
      periodMode,
      selectedDate,
      selectedMonth,
      customFrom,
      customTo,
      fromDate,
      toDate,
      activeEntryDate,
      timelineProductId,
      toast,
      clearToast,
      notify,
      routes,
      products,
      categories,
      customers,
      suppliers,
      stock,
      movements,
      purchases,
      sales,
      tradeSummary,
      timeline,
      deliveries,
      invoices,
      returnsList,
      damages,
      expenses,
      cash,
      pnl,
      auditLogs,
      refreshAll,
      login,
      logout,
      drillDownDate,
      stepPeriod,
      goToToday,
    ]
  );

  return <CrmContext.Provider value={contextValue}>{children}</CrmContext.Provider>;
}

export function useCrm() {
  const ctx = useContext(CrmContext);
  if (!ctx) {
    throw new Error("useCrm must be used inside CrmProvider");
  }
  return ctx;
}
