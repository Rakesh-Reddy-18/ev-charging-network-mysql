import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { api } from "../api";
import type { CongestionRow, HealthRow, Notify, Report, RevenueRow } from "../types";
import { Badge, Btn, Card, Empty, Table, inr } from "../components/ui";

const TT = { contentStyle: { background: "#111a2e", border: "1px solid #1f2b45", borderRadius: 8 }, cursor: { fill: "rgba(255,255,255,0.04)" } };

function SqlToggle({ report, endpoint }: { report: Report<unknown> | null; endpoint: string }) {
  const [open, setOpen] = useState(false);
  if (!report) return null;
  return (
    <div className="mt-4">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-xs text-sky-300 hover:text-sky-200">
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} SQL behind GET {endpoint}
      </button>
      {open && <pre className="mt-2 max-h-80 overflow-auto rounded-lg border border-line bg-ink p-3 text-xs leading-relaxed text-slate-300">{report.query}</pre>}
    </div>
  );
}

export default function Analytics({ notify }: { notify: Notify }) {
  const [rev, setRev] = useState<Report<RevenueRow> | null>(null);
  const [cong, setCong] = useState<Report<CongestionRow> | null>(null);
  const [health, setHealth] = useState<Report<HealthRow> | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [a, b, c] = await Promise.all([
        api.get<Report<RevenueRow>>("/reports/station-revenue"),
        api.get<Report<CongestionRow>>("/reports/peak-congestion"),
        api.get<Report<HealthRow>>("/reports/health-view"),
      ]);
      setRev(a); setCong(b); setHealth(c);
    } catch (e) { notify((e as Error).message, "err"); }
    finally { setLoading(false); }
  }, [notify]);

  useEffect(() => { void load(); }, [load]);

  const byConnector = useMemo(() => {
    const m = new Map<string, { connector: string; ports: number; faulted: number; revenue: number }>();
    for (const r of health?.rows ?? []) {
      const x = m.get(r.connector_type) ?? { connector: r.connector_type, ports: 0, faulted: 0, revenue: 0 };
      x.ports += r.total_ports; x.faulted += r.faulted_ports; x.revenue += r.total_revenue;
      m.set(r.connector_type, x);
    }
    return [...m.values()].map((x) => ({ ...x, revenue: +x.revenue.toFixed(2), fault_rate: x.ports ? +((100 * x.faulted) / x.ports).toFixed(1) : 0 }));
  }, [health]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-400">Each panel runs a query from <code className="text-slate-300">db/queries.sql</code> live against MySQL.</p>
        <Btn onClick={() => void load()} disabled={loading}><RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh</Btn>
      </div>

      <Card title="Station revenue and energy">
        <div className="grid gap-4 lg:grid-cols-2">
          {(["total_revenue", "total_energy_kwh"] as const).map((k) => (
            <div key={k} className="h-56">
              <p className="mb-1 text-xs text-slate-400">{k === "total_revenue" ? "Revenue (₹)" : "Energy dispensed (kWh)"}</p>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rev?.rows ?? []} margin={{ top: 5, right: 10, left: -5, bottom: 20 }}>
                  <CartesianGrid stroke="#1f2b45" strokeDasharray="3 3" />
                  <XAxis dataKey="station_name" stroke="#64748b" tick={{ fontSize: 10 }} interval={0} tickFormatter={(v: string) => v.split(" ")[0]} />
                  <YAxis stroke="#64748b" tick={{ fontSize: 11 }} />
                  <Tooltip {...TT} />
                  <Bar dataKey={k} fill={k === "total_revenue" ? "#38bdf8" : "#2dd4bf"} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ))}
        </div>
        <div className="mt-4">
          <Table head={["Station", "Ports", "Sessions", "Energy (kWh)", "Revenue", "Avg energy", "Avg revenue"]}>
            {(rev?.rows ?? []).map((r) => (
              <tr key={r.station_id}>
                <td className="px-3 py-2">{r.station_name}</td><td className="px-3 py-2">{r.ports}</td>
                <td className="px-3 py-2">{r.completed_sessions}</td>
                <td className="px-3 py-2">{r.total_energy_kwh.toFixed(2)}</td><td className="px-3 py-2">{inr(r.total_revenue)}</td>
                <td className="px-3 py-2">{r.avg_session_energy_kwh.toFixed(2)} kWh</td><td className="px-3 py-2">{inr(r.avg_session_revenue)}</td>
              </tr>
            ))}
          </Table>
        </div>
        <SqlToggle report={rev} endpoint="/api/reports/station-revenue" />
      </Card>

      <Card title="Peak-hour congestion (above 80% of ports in use, 18:00–22:00, last 30 days)">
        {cong && cong.rows.length === 0 ? <Empty>No station exceeded 80% port utilization in the evening peak.</Empty> : (
          <ul className="grid gap-3 md:grid-cols-2">
            {(cong?.rows ?? []).map((r) => (
              <li key={r.station_id} className="rounded-lg border border-rose-500/40 bg-rose-500/5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-100">{r.station_name}</span>
                  <Badge tone="bad">{r.peak_utilization_pct}% peak</Badge>
                </div>
                <p className="text-xs text-slate-500">{r.location_address}</p>
                <div className="mt-2 h-2 rounded bg-slate-800">
                  <div className="h-2 rounded bg-rose-400" style={{ width: `${r.peak_utilization_pct}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-slate-400">{r.peak_concurrent_ports} of {r.total_ports} ports charging at the same time</p>
              </li>
            ))}
          </ul>
        )}
        <SqlToggle report={cong} endpoint="/api/reports/peak-congestion" />
      </Card>

      <Card title="Station_Health_Revenue_View">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-56">
            <p className="mb-1 text-xs text-slate-400">Fault rate by connector type (%)</p>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byConnector} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid stroke="#1f2b45" strokeDasharray="3 3" />
                <XAxis dataKey="connector" stroke="#64748b" tick={{ fontSize: 11 }} />
                <YAxis stroke="#64748b" tick={{ fontSize: 11 }} domain={[0, 100]} />
                <Tooltip {...TT} />
                <Bar dataKey="fault_rate" name="Fault rate %" fill="#fb7185" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="h-56">
            <p className="mb-1 text-xs text-slate-400">Revenue by connector type (₹)</p>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byConnector} margin={{ top: 5, right: 10, left: -5, bottom: 0 }}>
                <CartesianGrid stroke="#1f2b45" strokeDasharray="3 3" />
                <XAxis dataKey="connector" stroke="#64748b" tick={{ fontSize: 11 }} />
                <YAxis stroke="#64748b" tick={{ fontSize: 11 }} />
                <Tooltip {...TT} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenue" name="Revenue" fill="#a78bfa" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="mt-4">
          <Table head={["Station", "Connector", "Ports", "Faulted", "Fault rate", "Avg session", "Revenue"]}>
            {(health?.rows ?? []).map((r) => (
              <tr key={`${r.station_id}-${r.connector_type}`}>
                <td className="px-3 py-2">{r.station_name}</td><td className="px-3 py-2">{r.connector_type}</td>
                <td className="px-3 py-2">{r.total_ports}</td><td className="px-3 py-2">{r.faulted_ports}</td>
                <td className="px-3 py-2"><Badge tone={r.fault_rate_pct > 0 ? "bad" : "ok"}>{r.fault_rate_pct.toFixed(1)}%</Badge></td>
                <td className="px-3 py-2">{r.avg_session_minutes == null ? "—" : `${r.avg_session_minutes.toFixed(1)} min`}</td>
                <td className="px-3 py-2">{inr(r.total_revenue)}</td>
              </tr>
            ))}
          </Table>
        </div>
        <SqlToggle report={health} endpoint="/api/reports/health-view" />
      </Card>
    </div>
  );
}
