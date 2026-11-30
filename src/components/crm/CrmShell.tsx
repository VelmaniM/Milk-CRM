"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Database,
  FileSpreadsheet,
  IndianRupee,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Users,
  X,
} from "lucide-react";
import { useCrm } from "./CrmProvider";

const SIDEBAR_PREFS_KEY = "milkflow_sidebar_prefs_v1";
const DEFAULT_SIDEBAR_WIDTH = 256;
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 360;
const COLLAPSED_SIDEBAR_WIDTH = 68;
const DEFAULT_OPEN_GROUPS: Record<string, boolean> = {
  "Daily Entry": true,
  Distribution: false,
  "Accounts & Backup": false,
};

export function CrmShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const crm = useCrm();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(DEFAULT_OPEN_GROUPS);
  const [prevPathname, setPrevPathname] = useState(pathname);
  const prefsLoadedRef = useRef(false);

  // Auto-open the sidebar group matching the active route during render (no effect cascade)
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    const groupRoutes: Array<[string, string[]]> = [
      ["Daily Entry", ["/purchases", "/sales", "/stock", "/expenses", "/returns-damages"]],
      ["Distribution", ["/deliveries", "/customers"]],
      ["Accounts & Backup", ["/ledger", "/cash-pnl", "/export", "/masters"]],
    ];
    const match = groupRoutes.find(([, routes]) => routes.includes(pathname));
    if (match && !openGroups[match[0]]) {
      setOpenGroups((prev) => ({ ...prev, [match[0]]: true }));
    }
  }

  // Load saved sidebar preferences after mount (prevents SSR hydration mismatch)
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const raw = window.localStorage.getItem(SIDEBAR_PREFS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            expanded?: boolean;
            width?: number;
            openGroups?: Record<string, boolean>;
          };
          if (typeof parsed.expanded === "boolean") setSidebarExpanded(parsed.expanded);
          if (
            typeof parsed.width === "number" &&
            parsed.width >= MIN_SIDEBAR_WIDTH &&
            parsed.width <= MAX_SIDEBAR_WIDTH
          ) {
            setSidebarWidth(parsed.width);
          }
          if (parsed.openGroups && typeof parsed.openGroups === "object") {
            setOpenGroups((prev) => ({ ...prev, ...parsed.openGroups }));
          }
        }
      } catch {
        // Ignore malformed storage
      } finally {
        prefsLoadedRef.current = true;
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist user's sidebar preferences automatically
  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try {
      window.localStorage.setItem(
        SIDEBAR_PREFS_KEY,
        JSON.stringify({
          expanded: sidebarExpanded,
          width: sidebarWidth,
          openGroups,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [sidebarExpanded, sidebarWidth, openGroups]);

  useEffect(() => {
    if (crm.booted && !crm.user) {
      router.replace("/login");
    }
  }, [crm.booted, crm.user, router]);

  if (!crm.booted || !crm.user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-xs text-slate-500">
        Loading MILKFLOW CRM...
      </div>
    );
  }

  const pendingDamages = crm.damages.filter((d) => d.status === "PENDING").length;
  const pendingReturns = crm.returnsList.filter(
    (r) => r.status === "RECORDED" || r.status === "INSPECTED"
  ).length;
  const pendingAlerts = pendingDamages + pendingReturns;

  const navGroups: Array<{
    title?: string;
    groupIcon?: React.ComponentType<{ className?: string }>;
    items: Array<{
      href: string;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      badge?: string;
    }>;
  }> = [
    {
      items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }],
    },
    {
      title: "Daily Entry",
      groupIcon: Layers,
      items: [
        { href: "/purchases", label: "Purchase", icon: ShoppingBag },
        { href: "/sales", label: "Sales", icon: ShoppingCart },
        { href: "/stock", label: "Stock & In Hand", icon: Package },
        { href: "/expenses", label: "Expenses", icon: Receipt },
        {
          href: "/returns-damages",
          label: "Damage & Return",
          icon: AlertTriangle,
          badge: pendingAlerts > 0 ? String(pendingAlerts) : undefined,
        },
      ],
    },
    {
      title: "Distribution",
      groupIcon: Compass,
      items: [
        { href: "/deliveries", label: "Delivery & Billing", icon: Truck },
        { href: "/customers", label: "Customers", icon: Users },
      ],
    },
    {
      title: "Accounts & Backup",
      groupIcon: BookOpen,
      items: [
        { href: "/ledger", label: "Day & Month Ledger", icon: CalendarRange },
        { href: "/cash-pnl", label: "Cash & P&L", icon: IndianRupee },
        { href: "/export", label: "Export", icon: FileSpreadsheet },
        { href: "/masters", label: "Masters & Audit", icon: Settings },
      ],
    },
  ];

  function startSidebarResize(e: React.MouseEvent) {
    e.preventDefault();
    setResizingSidebar(true);

    function onMouseMove(moveEvt: MouseEvent) {
      const nextX = moveEvt.clientX;
      if (nextX < 135) {
        setSidebarExpanded(false);
        return;
      }
      setSidebarExpanded(true);
      setSidebarWidth(Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, nextX)));
    }

    function onMouseUp() {
      setResizingSidebar(false);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    }

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  function toggleGroup(title: string) {
    setOpenGroups((prev) => ({ ...prev, [title]: !prev[title] }));
  }

  function navigateTo(href: string) {
    setMobileNavOpen(false);
    router.push(href);
  }

  async function handleLogout() {
    await crm.logout();
    router.replace("/login");
  }

  const userInitial = (crm.user.fullName || "M").trim().charAt(0).toUpperCase();

  function renderSidebar(expanded: boolean, isMobile = false) {
    return (
      <div className="flex h-full flex-col justify-between border-r border-slate-800/80 bg-slate-950 text-slate-100 select-none">
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Brand + Collapse/Expand Toggle */}
          <div
            className={`flex h-14 shrink-0 items-center border-b border-slate-800/80 ${
              expanded ? "justify-between px-4" : "justify-center px-2"
            }`}
          >
            {expanded ? (
              <>
                <button
                  type="button"
                  onClick={() => navigateTo("/dashboard")}
                  onMouseEnter={() => router.prefetch("/dashboard")}
                  className="flex cursor-pointer items-center gap-2.5 text-left"
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-950/50">
                    <Database className="h-4 w-4" />
                  </div>
                  <div className="leading-tight">
                    <p className="text-sm font-bold tracking-wide text-white">MILKFLOW</p>
                    <p className="text-[10px] font-medium text-emerald-400/90">Dairy CRM</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    isMobile ? setMobileNavOpen(false) : setSidebarExpanded(false)
                  }
                  className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800/80 hover:text-white"
                  title="Collapse sidebar"
                  aria-label="Collapse sidebar"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setSidebarExpanded(true)}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-emerald-400 ring-1 ring-slate-800 transition hover:bg-emerald-600 hover:text-white hover:ring-emerald-500"
                title="Expand sidebar"
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Grouped Dropdown Nav Links */}
          <nav
            className={`flex-1 overflow-y-auto [scrollbar-width:thin] ${
              expanded ? "space-y-1.5 px-3 py-3" : "space-y-2 px-2 py-3"
            }`}
          >
            {navGroups.map((group) => {
              const groupTitle = group.title;
              const GroupIcon = group.groupIcon;
              const isOpen = groupTitle ? Boolean(openGroups[groupTitle]) : true;
              const hasActiveChild = group.items.some((item) => item.href === pathname);
              const groupBadgeCount = group.items.reduce(
                (sum, item) => sum + (item.badge ? Number(item.badge) || 0 : 0),
                0
              );

              if (!groupTitle || !expanded) {
                return (
                  <div
                    key={groupTitle ?? "overview"}
                    className={
                      groupTitle && !expanded ? "border-t border-slate-800/70 pt-2" : ""
                    }
                  >
                    <div className="space-y-1">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const active = pathname === item.href;
                        return (
                          <button
                            key={item.href}
                            type="button"
                            title={item.label}
                            onClick={() => navigateTo(item.href)}
                            onMouseEnter={() => router.prefetch(item.href)}
                            className={`relative flex w-full cursor-pointer items-center rounded-xl text-left transition-all duration-150 ${
                              expanded ? "justify-between px-3 py-2.5" : "justify-center p-2.5"
                            } text-xs font-medium ${
                              active
                                ? "bg-emerald-600 text-white shadow-sm shadow-emerald-950/40"
                                : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
                            }`}
                          >
                            <span className="flex items-center gap-3">
                              <Icon
                                className={`h-4 w-4 shrink-0 ${
                                  active ? "text-white" : "text-slate-400"
                                }`}
                              />
                              {expanded && <span>{item.label}</span>}
                            </span>
                            {expanded && item.badge && (
                              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {item.badge}
                              </span>
                            )}
                            {!expanded && item.badge && (
                              <span
                                className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-slate-950"
                                title={`${item.badge} pending`}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={groupTitle}
                  className="rounded-xl bg-white/[0.02] p-1 ring-1 ring-white/[0.04]"
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(groupTitle)}
                    aria-expanded={isOpen}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition ${
                      hasActiveChild
                        ? "text-emerald-400"
                        : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {GroupIcon && (
                        <GroupIcon
                          className={`h-4 w-4 shrink-0 ${
                            hasActiveChild ? "text-emerald-400" : "text-slate-400"
                          }`}
                        />
                      )}
                      <span>{groupTitle}</span>
                      {!isOpen && groupBadgeCount > 0 && (
                        <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[9px] font-bold text-white">
                          {groupBadgeCount}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-slate-500 transition-transform duration-200 ${
                        isOpen ? "rotate-180 text-slate-300" : ""
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div className="mt-1 space-y-0.5 px-1 pb-1">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const active = pathname === item.href;
                        return (
                          <button
                            key={item.href}
                            type="button"
                            title={item.label}
                            onClick={() => navigateTo(item.href)}
                            onMouseEnter={() => router.prefetch(item.href)}
                            className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-all duration-150 ${
                              active
                                ? "bg-emerald-600 text-white shadow-sm"
                                : "text-slate-300 hover:bg-white/[0.07] hover:text-white"
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <Icon
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  active ? "text-white" : "text-slate-400"
                                }`}
                              />
                              <span>{item.label}</span>
                            </span>
                            {item.badge && (
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                  active
                                    ? "bg-white/20 text-white"
                                    : "bg-rose-500 text-white"
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* Compact User Footer */}
        <div className={`border-t border-slate-800/80 ${expanded ? "p-3" : "p-2"}`}>
          {expanded ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-2.5 py-2 ring-1 ring-white/[0.06]">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/30">
                  {userInitial}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white">
                    {crm.user!.fullName}
                  </p>
                  <p className="truncate text-[10px] text-slate-400">
                    {crm.user!.roleName}
                    {crm.health ? ` • ${crm.health.istToday}` : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                title="Sign out"
                aria-label="Sign out"
                className="shrink-0 rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-400"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleLogout()}
              title={`Sign out (${crm.user!.fullName})`}
              aria-label="Sign out"
              className="flex w-full items-center justify-center rounded-xl bg-white/[0.04] p-2.5 text-slate-300 transition hover:bg-rose-600 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden overscroll-none bg-[#f4f7f6]">
      {/* Desktop Sidebar: User-Resizable Width or Slim Icon Rail */}
      <aside
        style={{ width: sidebarExpanded ? `${sidebarWidth}px` : `${COLLAPSED_SIDEBAR_WIDTH}px` }}
        className={`relative hidden h-full shrink-0 lg:block ${
          resizingSidebar ? "transition-none" : "transition-[width] duration-200"
        }`}
      >
        <div className="h-full">{renderSidebar(sidebarExpanded)}</div>
        {/* Drag-to-Resize Handle */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar width"
          title="Drag to resize sidebar (double-click to reset)"
          onMouseDown={startSidebarResize}
          onDoubleClick={() => {
            setSidebarExpanded(true);
            setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
          }}
          className="absolute inset-y-0 right-0 z-40 w-1.5 cursor-col-resize bg-transparent"
        />
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <div className="h-full w-64" onClick={(e) => e.stopPropagation()}>
            {renderSidebar(true, true)}
          </div>
          <div className="flex-1 bg-slate-900/50 p-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="rounded-lg bg-white p-1.5 text-slate-800 shadow"
              aria-label="Close mobile menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area (Locked Viewport; Only Main Scrolls Internally) */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-30 shrink-0 border-b border-slate-200/80 bg-white/95 px-4 py-2.5 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-700 lg:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-4 w-4" />
              </button>

              {/* Tally Period Bar */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded-xl bg-slate-100 p-0.5">
                  {(
                    [
                      { id: "DAY", label: "Day" },
                      { id: "MONTH", label: "Month" },
                      { id: "RANGE", label: "Range" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => crm.setPeriodMode(m.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        crm.periodMode === m.id
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {crm.periodMode === "DAY" && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => crm.stepPeriod(-1)}
                      className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50"
                      title="Previous Day"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="date"
                      value={crm.selectedDate}
                      onChange={(e) => crm.setSelectedDate(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => crm.stepPeriod(1)}
                      className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50"
                      title="Next Day"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {crm.periodMode === "MONTH" && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => crm.stepPeriod(-1)}
                      className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50"
                      title="Previous Month"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="month"
                      value={crm.selectedMonth}
                      onChange={(e) => crm.setSelectedMonth(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => crm.stepPeriod(1)}
                      className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50"
                      title="Next Month"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {crm.periodMode === "RANGE" && (
                  <div className="flex items-center gap-1">
                    <input
                      type="date"
                      value={crm.customFrom}
                      onChange={(e) => crm.setCustomFrom(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                    />
                    <span className="text-xs text-slate-400">→</span>
                    <input
                      type="date"
                      value={crm.customTo}
                      onChange={(e) => crm.setCustomTo(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={crm.goToToday}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-100"
                >
                  Today
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 sm:inline-block">
                {crm.fromDate === crm.toDate ? crm.fromDate : `${crm.fromDate} → ${crm.toDate}`}
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto overscroll-none p-4 sm:p-6">
          <div className="mx-auto w-full max-w-6xl">
            {crm.toast && (
              <div
                className={`mb-4 flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium shadow-sm ${
                  crm.toast.kind === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-800"
                }`}
              >
                <span>{crm.toast.msg}</span>
                <button
                  type="button"
                  onClick={crm.clearToast}
                  className="ml-4 text-[11px] underline"
                >
                  Dismiss
                </button>
              </div>
            )}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
