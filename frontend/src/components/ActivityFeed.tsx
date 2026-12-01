import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { api } from "../api";
import type { ActivityEntry } from "../types";
import { Badge, Empty } from "./ui";

type Tone = "ok" | "info" | "bad" | "warn" | "mute";
const TONE: Record<string, Tone> = {
  CREATE: "ok", TOPUP: "ok", SESSION_END: "ok", UPDATE: "info", SESSION_START: "info",
  DELETE: "bad", SESSION_ABORT: "warn", PORT_STATUS: "warn",
};

/** Live view of the backend activity log (polls every 2 s). Click a row to see the stored data. */
export default function ActivityFeed({ entities, limit = 10, paused = false }: {
  entities?: string[]; limit?: number; paused?: boolean;
}) {
  const [rows, setRows] = useState<ActivityEntry[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const key = entities?.join(",") ?? "";

  useEffect(() => {
    if (paused) return;
    let alive = true;
    const load = async () => {
      try {
        const q = new URLSearchParams({ limit: String(limit) });
        if (key) q.set("entity", key);
        const r = await api.get<ActivityEntry[]>(`/activity?${q.toString()}`);
        if (alive) setRows(r);
      } catch { /* the header's API indicator already reports connectivity */ }
    };
    void load();
    const id = setInterval(() => void load(), 2000);
    return () => { alive = false; clearInterval(id); };
  }, [key, limit, paused]);

  if (rows === null) return <p className="text-sm text-slate-500">Loading log…</p>;
  if (rows.length === 0) return <Empty>No activity yet. Create, edit or delete something and it appears here.</Empty>;

  return (
    <ul className="divide-y divide-line/70 rounded-lg border border-line bg-ink font-mono text-xs">
      {rows.map((r) => (
        <li key={r.log_id}>
          <button onClick={() => setOpen(open === r.log_id ? null : r.log_id)} aria-expanded={open === r.log_id}
            className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-white/5">
            <span className="mt-0.5 text-slate-500">{open === r.log_id ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</span>
            <span className="w-16 shrink-0 text-slate-500">{new Date(r.created_at).toLocaleTimeString([], { hour12: false })}</span>
            <span className="w-28 shrink-0"><Badge tone={TONE[r.action] ?? "mute"}>{r.action}</Badge></span>
            <span className="w-24 shrink-0 text-slate-400">{r.entity}{r.entity_id != null ? ` #${r.entity_id}` : ""}</span>
            <span className="min-w-0 flex-1 break-words text-slate-200">{r.summary}</span>
          </button>
          {open === r.log_id && (
            <pre className="max-h-72 overflow-auto border-t border-line/70 bg-black/30 px-4 py-3 text-[11px] leading-relaxed text-slate-300">
              {r.details ? JSON.stringify(r.details, null, 2) : "No stored data for this event."}
            </pre>
          )}
        </li>
      ))}
    </ul>
  );
}
