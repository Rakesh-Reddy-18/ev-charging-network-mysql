import { useCallback, useEffect, useRef, useState } from "react";
import { BarChart3, Gauge, LayoutGrid, Plug, ScrollText, Users } from "lucide-react";
import { api } from "./api";
import type { Notify } from "./types";
import NetworkOverview from "./views/NetworkOverview";
import PortMatrix from "./views/PortMatrix";
import Analytics from "./views/Analytics";
import Manager from "./views/Manager";
import ActivityLog from "./views/ActivityLog";

const VIEWS = [
  { id: "load", label: "Network & grid load", icon: Gauge },
  { id: "ports", label: "Stations & ports", icon: LayoutGrid },
  { id: "analytics", label: "Analytics & SQL reports", icon: BarChart3 },
  { id: "manage", label: "Users, vehicles & tariffs", icon: Users },
  { id: "activity", label: "Activity log", icon: ScrollText },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

export default function App() {
  const [view, setView] = useState<ViewId>("load");
  const [online, setOnline] = useState<boolean | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind: "ok" | "err" } | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const notify: Notify = useCallback((msg, kind = "ok") => {
    setToast({ msg, kind });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 5000);
  }, []);

  useEffect(() => {
    const ping = () => api.get("/health").then(() => setOnline(true), () => setOnline(false));
    void ping();
    const id = setInterval(ping, 10000);
    return () => clearInterval(id);
  }, []);

  const title = VIEWS.find((v) => v.id === view)!.label;

  return (
    <div className="min-h-screen lg:flex">
      <aside className="border-b border-line bg-panel lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-2.5 px-5 py-4">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-sky-500 text-slate-950"><Plug size={18} /></span>
          <div>
            <p className="font-semibold leading-tight text-slate-50">EV Network Control</p>
            <p className="text-xs text-slate-400">Bengaluru charging grid</p>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible">
          {VIEWS.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setView(id)} aria-current={view === id ? "page" : undefined}
              className={`flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                view === id ? "bg-sky-500/15 text-sky-200" : "text-slate-300 hover:bg-white/5"}`}>
              <Icon size={16} />{label}
            </button>
          ))}
        </nav>
        <div className="hidden px-5 pt-4 text-xs text-slate-400 lg:block">
          <span className={`mr-2 inline-block h-2 w-2 rounded-full ${online ? "bg-emerald-400" : online === false ? "bg-rose-400" : "bg-slate-500"}`} />
          {online ? "API connected" : online === false ? "API unreachable" : "Connecting…"}
        </div>
      </aside>

      <main className="min-w-0 flex-1 p-4 sm:p-6">
        <h1 className="mb-5 text-xl font-semibold text-slate-50">{title}</h1>
        {view === "load" && <NetworkOverview notify={notify} />}
        {view === "ports" && <PortMatrix notify={notify} />}
        {view === "analytics" && <Analytics notify={notify} />}
        {view === "manage" && <Manager notify={notify} />}
        {view === "activity" && <ActivityLog />}
      </main>

      {toast && (
        <div role="status" className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-lg border px-4 py-3 text-sm shadow-xl ${
          toast.kind === "ok" ? "border-emerald-500/40 bg-emerald-950 text-emerald-100" : "border-rose-500/40 bg-rose-950 text-rose-100"}`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
