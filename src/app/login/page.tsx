"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Database } from "lucide-react";
import { useCrm } from "@/components/crm/CrmProvider";

export default function LoginPage() {
  const crm = useCrm();
  const router = useRouter();
  const [email, setEmail] = useState("manager@milkflow.local");
  const [password, setPassword] = useState("milkflow123");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (crm.booted && crm.user) {
      router.replace("/dashboard");
    }
  }, [crm.booted, crm.user, router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await crm.login(email, password);
      router.replace("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex h-dvh items-center justify-center overflow-y-auto overscroll-none bg-slate-100 px-4 py-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">MILKFLOW CRM</h1>
            <p className="text-xs text-slate-500">
              Dairy Distribution ERP {crm.health ? `• ${crm.health.istToday} IST (${crm.health.financialYear})` : ""}
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? "Signing in..." : "Sign in to MILKFLOW"}
          </button>
        </form>

        <div className="mt-5 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
          <p className="mb-1.5 font-semibold text-slate-800">
            Quick Role Select (password: milkflow123)
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {[
              "admin@milkflow.local",
              "manager@milkflow.local",
              "staff@milkflow.local",
              "accountant@milkflow.local",
            ].map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  setEmail(em);
                  setPassword("milkflow123");
                }}
                className="rounded border border-slate-200 bg-white px-2 py-1.5 text-left font-mono text-[11px] hover:border-emerald-500"
              >
                {em.split("@")[0]}
              </button>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}

