import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { PortStatus } from "../types";

export const inr = (n: number | null | undefined) =>
  "₹" + (n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const kw = (n: number | null | undefined, d = 1) => `${(n ?? 0).toFixed(d)} kW`;
export const clock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : "—";

export const inputCls =
  "w-full rounded-md border border-line bg-ink px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 " +
  "focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400";

export function Card({ title, icon, action, children, className = "" }: {
  title?: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`rounded-xl border border-line bg-panel ${className}`}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">{icon}{title}</h2>
          {action}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

const VARIANT = {
  primary: "bg-sky-500 text-slate-950 hover:bg-sky-400",
  success: "bg-emerald-500 text-slate-950 hover:bg-emerald-400",
  ghost: "border border-line text-slate-200 hover:bg-white/5",
  danger: "border border-rose-500/40 text-rose-300 hover:bg-rose-500/10",
};

export function Btn({ variant = "ghost", className = "", ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANT }) {
  return (
    <button
      {...rest}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ` +
        `focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 ` +
        `disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT[variant]} ${className}`}
    />
  );
}

export const STATUS: Record<PortStatus, { tile: string; dot: string }> = {
  Available:   { tile: "border-emerald-500/40 bg-emerald-500/10", dot: "bg-emerald-400" },
  Occupied:    { tile: "border-sky-500/50 bg-sky-500/10",         dot: "bg-sky-400" },
  Faulted:     { tile: "border-rose-500/50 bg-rose-500/10",       dot: "bg-rose-400" },
  Maintenance: { tile: "border-amber-500/50 bg-amber-500/10",     dot: "bg-amber-400" },
};

export function Badge({ tone, children }: { tone: "ok" | "info" | "bad" | "warn" | "mute"; children: ReactNode }) {
  const cls = {
    ok: "bg-emerald-500/15 text-emerald-300", info: "bg-sky-500/15 text-sky-300",
    bad: "bg-rose-500/15 text-rose-300", warn: "bg-amber-500/15 text-amber-300", mute: "bg-slate-500/15 text-slate-300",
  }[tone];
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}

export function StatTile({ label, value, sub, icon }: { label: string; value: string; sub?: string; icon: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="flex items-center justify-between text-slate-400">
        <span className="text-sm">{label}</span>{icon}
      </div>
      <div className="mt-2 text-2xl font-semibold text-slate-50">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-400">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-slate-400">{children}</p>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-slate-400">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line text-slate-400">
            {head.map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line/70">{children}</tbody>
      </table>
    </div>
  );
}
