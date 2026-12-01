import { useCallback, useEffect, useRef, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, Bot, Gauge, Play, Square, TriangleAlert, Zap } from "lucide-react";
import { api } from "../api";
import type { Notify, SessionRow, StationLoad } from "../types";
import { Badge, Btn, Card, StatTile, Table, clock, inr, kw } from "../components/ui";

const PALETTE = ["bg-sky-500", "bg-violet-500", "bg-teal-400", "bg-amber-500", "bg-pink-500", "bg-cyan-400"];
interface Point { t: string; allocated: number; demand: number }
type Key = "allocated_kw" | "demand_kw" | "max_grid_capacity_kw" | "active_sessions";
const sum = (a: StationLoad[], k: Key) => a.reduce((x, s) => x + s[k], 0);

function CapEditor({ station, onApply }: { station: StationLoad; onApply: (id: number, v: number) => Promise<void> }) {
  const [v, setV] = useState(String(station.max_grid_capacity_kw));
  useEffect(() => setV(String(station.max_grid_capacity_kw)), [station.max_grid_capacity_kw]);
  const changed = Number(v) > 0 && Number(v) !== station.max_grid_capacity_kw;
  return (
    <div className="flex items-center gap-2 text-xs text-slate-400">
      <span>Grid cap</span>
      <input type="number" min={10} step={10} value={v} onChange={(e) => setV(e.target.value)}
        className="w-20 rounded border border-line bg-ink px-2 py-1 text-slate-100 focus:border-sky-400 focus:outline-none" />
      <span>kW</span>
      {changed && <Btn className="!px-2 !py-0.5 text-xs" onClick={() => onApply(station.station_id, Number(v))}>Apply</Btn>}
    </div>
  );
}

function StationCard({ s, onSim, onCap, busy }: {
  s: StationLoad; busy: boolean;
  onSim: (kind: "start" | "stop", id: number) => void; onCap: (id: number, v: number) => Promise<void>;
}) {
  const cap = s.max_grid_capacity_kw;
  return (
    <Card className={s.throttled ? "!border-amber-500/50" : ""}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-50">{s.name}</h3>
          <p className="text-xs text-slate-400">{s.active_sessions} of {s.total_ports} ports charging</p>
        </div>
        {s.throttled
          ? <Badge tone="warn">Throttled to {(s.throttle_factor * 100).toFixed(0)}%</Badge>
          : <Badge tone="ok">Full speed</Badge>}
      </div>

      <div className="mt-4 flex items-end justify-between">
        <span className="text-2xl font-semibold text-slate-50">{kw(s.allocated_kw)}</span>
        <span className="text-sm text-slate-400">of {kw(cap, 0)} grid cap · {s.utilization_pct}%</span>
      </div>
      <div className="mt-2 h-5 overflow-hidden rounded bg-slate-800/80" role="img"
        aria-label={`${s.allocated_kw} kW allocated of ${cap} kW`}>
        <div className="flex h-full">
          {s.sessions.map((x, i) => (
            <div key={x.session_id} title={`${x.license_plate}: ${x.allocated_power_kw} kW`}
              className={`${PALETTE[i % PALETTE.length]} h-full border-r border-ink/70 transition-all duration-700`}
              style={{ width: `${Math.min(100, (x.allocated_power_kw / cap) * 100)}%` }} />
          ))}
        </div>
      </div>
      {s.throttled && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300">
          <TriangleAlert size={13} /> Sessions requested {kw(s.demand_kw, 0)}; each is scaled by the same factor to stay under the cap.
        </p>
      )}

      <ul className="mt-4 space-y-2.5">
        {s.sessions.length === 0 && <li className="text-sm text-slate-500">No active sessions. Start a simulated charge to see the load move.</li>}
        {s.sessions.map((x, i) => {
          const pct = (x.allocated_power_kw / x.max_power_kw) * 100;
          return (
            <li key={x.session_id} className="text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-slate-200">
                  <span className={`h-2.5 w-2.5 rounded-sm ${PALETTE[i % PALETTE.length]}`} />
                  {x.license_plate}
                  <span className="text-xs text-slate-500">{x.connector_type} · {Math.round(x.elapsed_min)} min</span>
                </span>
                <span className="text-slate-300">{x.allocated_power_kw.toFixed(1)} <span className="text-slate-500">/ {x.max_power_kw.toFixed(0)} kW</span></span>
              </div>
              <div className="mt-1 h-1 rounded bg-slate-800">
                <div className={`h-1 rounded transition-all duration-700 ${pct < 99.5 ? "bg-amber-400" : "bg-emerald-400"}`}
                  style={{ width: `${pct}%` }} />
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <CapEditor station={s} onApply={onCap} />
        <div className="flex gap-2">
          <Btn variant="success" disabled={busy} onClick={() => onSim("start", s.station_id)}><Play size={14} /> Start</Btn>
          <Btn disabled={busy || s.active_sessions === 0} onClick={() => onSim("stop", s.station_id)}><Square size={14} /> Stop</Btn>
        </div>
      </div>
    </Card>
  );
}

export default function NetworkOverview({ notify }: { notify: Notify }) {
  const [stations, setStations] = useState<StationLoad[]>([]);
  const [recent, setRecent] = useState<SessionRow[]>([]);
  const [history, setHistory] = useState<Point[]>([]);
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const latest = useRef<StationLoad[]>([]);

  const load = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([
        api.get<StationLoad[]>("/stations/load"), api.get<SessionRow[]>("/sessions?limit=8"),
      ]);
      latest.current = s; setStations(s); setRecent(r);
      setHistory((h) => [...h.slice(-59), {
        t: new Date().toLocaleTimeString([], { hour12: false }),
        allocated: +sum(s, "allocated_kw").toFixed(1), demand: +sum(s, "demand_kw").toFixed(1),
      }]);
    } catch (e) { notify((e as Error).message, "err"); }
  }, [notify]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 3000);
    return () => clearInterval(id);
  }, [load]);

  const simulate = useCallback(async (kind: "start" | "stop", stationId?: number, quiet = false) => {
    if (!quiet) setBusy(true);
    try {
      const q = stationId ? `?station_id=${stationId}` : "";
      const { session: s } = await api.post<{ session: SessionRow }>(`/simulator/${kind}${q}`);
      if (!quiet) notify(kind === "start"
        ? `Started ${s.license_plate} on ${s.serial_number} at ${s.station_name}`
        : `Completed ${s.license_plate}: ${s.energy_consumed_kwh.toFixed(1)} kWh, ${inr(s.total_cost)}`);
      await load();
    } catch (e) { if (!quiet) notify((e as Error).message, "err"); }
    finally { if (!quiet) setBusy(false); }
  }, [load, notify]);

  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => {
      const active = sum(latest.current, "active_sessions");
      void simulate(Math.random() < (active < 7 ? 0.7 : 0.3) ? "start" : "stop", undefined, true);
    }, 3500);
    return () => clearInterval(id);
  }, [auto, simulate]);

  const setCap = useCallback(async (id: number, v: number) => {
    try {
      await api.patch(`/stations/${id}`, { max_grid_capacity_kw: v });
      notify(`Grid cap set to ${v} kW; sessions re-balanced`);
      await load();
    } catch (e) { notify((e as Error).message, "err"); }
  }, [load, notify]);

  const alloc = sum(stations, "allocated_kw");
  const cap = sum(stations, "max_grid_capacity_kw");
  const throttled = stations.filter((s) => s.throttled).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-slate-400">
          Each station shares a fixed grid connection. When the chargers in use ask for more than it can deliver,
          every session is slowed by the same factor, and sped back up as soon as someone unplugs.
        </p>
        <div className="flex flex-wrap gap-2">
          <Btn variant="success" disabled={busy} onClick={() => void simulate("start")}><Play size={14} /> Simulate start</Btn>
          <Btn disabled={busy} onClick={() => void simulate("stop")}><Square size={14} /> Simulate stop</Btn>
          <Btn variant={auto ? "primary" : "ghost"} onClick={() => setAuto((a) => !a)} aria-pressed={auto}>
            <Bot size={14} /> {auto ? "Auto-simulating" : "Auto-simulate"}
          </Btn>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Power delivered" value={kw(alloc)} sub={`of ${kw(cap, 0)} total grid capacity`} icon={<Zap size={16} />} />
        <StatTile label="Network load" value={cap ? `${((alloc / cap) * 100).toFixed(0)}%` : "—"} sub="allocated vs capacity" icon={<Gauge size={16} />} />
        <StatTile label="Active sessions" value={String(sum(stations, "active_sessions"))} sub={`${stations.length} stations`} icon={<Activity size={16} />} />
        <StatTile label="Stations throttled" value={String(throttled)} sub={throttled ? "demand above grid cap" : "all at full speed"} icon={<TriangleAlert size={16} />} />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {stations.map((s) => <StationCard key={s.station_id} s={s} busy={busy} onSim={(k, id) => void simulate(k, id)} onCap={setCap} />)}
      </div>

      <Card title="Network power over time (kW)">
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid stroke="#1f2b45" strokeDasharray="3 3" />
              <XAxis dataKey="t" stroke="#64748b" tick={{ fontSize: 11 }} minTickGap={40} />
              <YAxis stroke="#64748b" tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={{ background: "#111a2e", border: "1px solid #1f2b45", borderRadius: 8 }} />
              <Area type="monotone" dataKey="demand" name="Requested" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.12} isAnimationActive={false} />
              <Area type="monotone" dataKey="allocated" name="Delivered" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.25} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title="Latest sessions">
        <Table head={["Started", "Station", "Vehicle", "Port", "Status", "Energy", "Cost"]}>
          {recent.map((r) => (
            <tr key={r.session_id}>
              <td className="px-3 py-2 text-slate-400">{clock(r.start_time)}</td>
              <td className="px-3 py-2">{r.station_name}</td>
              <td className="px-3 py-2">{r.license_plate}</td>
              <td className="px-3 py-2 text-slate-400">{r.serial_number}</td>
              <td className="px-3 py-2"><Badge tone={r.session_status === "Active" ? "info" : r.session_status === "Completed" ? "ok" : "bad"}>{r.session_status}</Badge></td>
              <td className="px-3 py-2">{r.energy_consumed_kwh.toFixed(1)} kWh</td>
              <td className="px-3 py-2">{inr(r.total_cost)}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
