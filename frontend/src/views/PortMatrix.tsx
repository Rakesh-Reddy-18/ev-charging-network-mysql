import { useCallback, useEffect, useState } from "react";
import { Wrench, Zap } from "lucide-react";
import { api } from "../api";
import type { MatrixPort, MatrixStation, Notify, PortStatus } from "../types";
import { Btn, Card, STATUS } from "../components/ui";

const LEGEND: PortStatus[] = ["Available", "Occupied", "Faulted", "Maintenance"];

export default function PortMatrix({ notify }: { notify: Notify }) {
  const [stations, setStations] = useState<MatrixStation[]>([]);

  const load = useCallback(async () => {
    try { setStations(await api.get<MatrixStation[]>("/stations/matrix")); }
    catch (e) { notify((e as Error).message, "err"); }
  }, [notify]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 4000);
    return () => clearInterval(id);
  }, [load]);

  const act = async (p: MatrixPort, kind: "fault" | "maint") => {
    const risky = p.status === "Occupied" && "This port has an active session. Continuing aborts it (no charge). Continue?";
    if (risky && !window.confirm(risky)) return;
    try {
      const res = kind === "fault"
        ? await api.post<{ message: string }>(`/ports/${p.port_id}/toggle-fault`)
        : await api.put<{ message: string }>(`/ports/${p.port_id}/status`, { status: p.status === "Maintenance" ? "Available" : "Maintenance" });
      notify(`${p.serial_number}: ${res.message}`);
      await load();
    } catch (e) { notify((e as Error).message, "err"); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4 text-sm text-slate-400">
        {LEGEND.map((s) => (
          <span key={s} className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${STATUS[s].dot}`} />{s}</span>
        ))}
        <span className="ml-auto text-xs text-slate-500">Faulting a busy port aborts its session and re-balances the station.</span>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {stations.map((st) => (
          <Card key={st.station_id} title={st.name}
            action={<span className="text-xs text-slate-400">{st.ports.filter((p) => p.status === "Available").length} of {st.ports.length} available</span>}>
            <p className="mb-3 text-xs text-slate-500">{st.location_address}</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {st.ports.map((p) => (
                <div key={p.port_id} className={`flex flex-col rounded-lg border p-3 ${STATUS[p.status].tile}`}>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
                      <Zap size={14} />{p.connector_type}
                    </span>
                    <span className={`h-2.5 w-2.5 rounded-full ${STATUS[p.status].dot}`} />
                  </div>
                  <span className="mt-1 text-xs text-slate-400">{p.serial_number}</span>
                  <span className="text-xs text-slate-400">{p.max_power_kw.toFixed(0)} kW max</span>
                  <span className="mt-2 min-h-[2.25rem] text-xs text-slate-200">
                    <span className="font-medium">{p.status}</span>
                    {p.license_plate && <><br />{p.license_plate} · {p.allocated_power_kw?.toFixed(1)} kW</>}
                  </span>
                  <div className="mt-2 flex gap-1.5">
                    <Btn variant={p.status === "Faulted" ? "success" : "danger"} className="flex-1 !px-2 !py-1 text-xs"
                      onClick={() => void act(p, "fault")}>{p.status === "Faulted" ? "Clear fault" : "Fault"}</Btn>
                    <Btn className="!px-2 !py-1 text-xs" title={p.status === "Maintenance" ? "End maintenance" : "Set maintenance"}
                      aria-label="Toggle maintenance" onClick={() => void act(p, "maint")}><Wrench size={13} /></Btn>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
