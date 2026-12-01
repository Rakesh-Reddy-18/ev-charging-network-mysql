import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Car, CircleDollarSign, Pencil, Plus, Trash2, Users, Wallet } from "lucide-react";
import { api } from "../api";
import type { Connector, Notify, Tariff, User, Vehicle } from "../types";
import ActivityFeed from "../components/ActivityFeed";
import { Badge, Btn, Card, Field, Table, inputCls, inr } from "../components/ui";

function useRows<T>(path: string, notify: Notify) {
  const [rows, setRows] = useState<T[]>([]);
  const reload = useCallback(async () => {
    try { setRows(await api.get<T[]>(path)); } catch (e) { notify((e as Error).message, "err"); }
  }, [path, notify]);
  useEffect(() => { void reload(); }, [reload]);
  return [rows, reload] as const;
}

function useRunner(notify: Notify, reload: () => Promise<void>) {
  return async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); notify(ok); await reload(); return true; }
    catch (e) { notify((e as Error).message, "err"); return false; }
  };
}

const confirmDelete = (what: string) => window.confirm(`Delete ${what}? This cannot be undone.`);

/* ------------------------------------------------------------------ users */
function UsersTab({ notify }: { notify: Notify }) {
  const [rows, reload] = useRows<User>("/users", notify);
  const run = useRunner(notify, reload);
  const blank = { full_name: "", email: "", phone: "", wallet_balance: "500" };
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<number | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = editing
      ? await run(() => api.put(`/users/${editing}`, { full_name: f.full_name, email: f.email, phone: f.phone || null }), "User updated")
      : await run(() => api.post("/users", { ...f, phone: f.phone || null, wallet_balance: Number(f.wallet_balance) }), "User registered");
    if (ok) { setF(blank); setEditing(null); }
  };
  const edit = (u: User) => { setEditing(u.user_id); setF({ full_name: u.full_name, email: u.email, phone: u.phone ?? "", wallet_balance: "" }); };
  const topUp = (u: User) => {
    const v = Number(window.prompt(`Add funds to ${u.full_name}'s wallet (₹)`, "500"));
    if (v > 0) void run(() => api.post(`/users/${u.user_id}/topup`, { amount: v }), `Added ${inr(v)} to ${u.full_name}`);
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[22rem_1fr]">
      <Card title={editing ? "Edit user" : "Register EV user"} icon={<Users size={16} />}>
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <Field label="Full name"><input required className={inputCls} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
          <Field label="Email"><input required type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Phone"><input className={inputCls} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          {!editing && (
            <Field label="Opening wallet balance (₹)"><input required type="number" min={0} step="0.01" className={inputCls} value={f.wallet_balance} onChange={(e) => setF({ ...f, wallet_balance: e.target.value })} /></Field>
          )}
          <div className="flex gap-2">
            <Btn type="submit" variant="primary"><Plus size={14} /> {editing ? "Save changes" : "Register user"}</Btn>
            {editing && <Btn type="button" onClick={() => { setEditing(null); setF(blank); }}>Cancel</Btn>}
          </div>
        </form>
      </Card>
      <Card title={`Users (${rows.length})`}>
        <Table head={["Name", "Email", "Phone", "Wallet", "Vehicles", ""]}>
          {rows.map((u) => (
            <tr key={u.user_id}>
              <td className="px-3 py-2 font-medium text-slate-100">{u.full_name}</td>
              <td className="px-3 py-2 text-slate-400">{u.email}</td>
              <td className="px-3 py-2 text-slate-400">{u.phone ?? "—"}</td>
              <td className="px-3 py-2">{inr(u.wallet_balance)}</td>
              <td className="px-3 py-2">{u.vehicle_count}</td>
              <td className="px-3 py-2">
                <div className="flex justify-end gap-1.5">
                  <Btn className="!px-2" title="Add funds" aria-label="Add funds" onClick={() => topUp(u)}><Wallet size={14} /></Btn>
                  <Btn className="!px-2" title="Edit" aria-label="Edit user" onClick={() => edit(u)}><Pencil size={14} /></Btn>
                  <Btn variant="danger" className="!px-2" title="Delete" aria-label="Delete user"
                    onClick={() => confirmDelete(u.full_name) && void run(() => api.del(`/users/${u.user_id}`), "User deleted")}><Trash2 size={14} /></Btn>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}

/* --------------------------------------------------------------- vehicles */
const CONNECTORS: Connector[] = ["CCS2", "Type-2", "CHAdeMO"];

function VehiclesTab({ notify }: { notify: Notify }) {
  const [rows, reload] = useRows<Vehicle>("/vehicles", notify);
  const [users] = useRows<User>("/users", notify);
  const [conn] = useRows<{ connector_type: Connector; ports: number }>("/connectors", notify);
  const run = useRunner(notify, reload);
  const blank = { user_id: "", license_plate: "", make_model: "", battery_capacity_kwh: "", supported_connector: "CCS2" as Connector };
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<number | null>(null);
  const portsFor = (c: Connector) => conn.find((x) => x.connector_type === c)?.ports ?? 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const payload = { ...f, user_id: Number(f.user_id), battery_capacity_kwh: Number(f.battery_capacity_kwh) };
    const ok = editing
      ? await run(() => api.put(`/vehicles/${editing}`, payload), "Vehicle updated")
      : await run(() => api.post("/vehicles", payload), "Vehicle linked");
    if (ok) { setF(blank); setEditing(null); }
  };
  const edit = (v: Vehicle) => {
    setEditing(v.vehicle_id);
    setF({ user_id: String(v.user_id), license_plate: v.license_plate, make_model: v.make_model,
      battery_capacity_kwh: String(v.battery_capacity_kwh), supported_connector: v.supported_connector });
  };
  const n = portsFor(f.supported_connector);

  return (
    <div className="grid gap-5 xl:grid-cols-[22rem_1fr]">
      <Card title={editing ? "Edit vehicle" : "Link a vehicle"} icon={<Car size={16} />}>
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <Field label="Owner">
            <select required className={inputCls} value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })}>
              <option value="">Select a user</option>
              {users.map((u) => <option key={u.user_id} value={u.user_id}>{u.full_name}</option>)}
            </select>
          </Field>
          <Field label="License plate"><input required className={inputCls} value={f.license_plate} onChange={(e) => setF({ ...f, license_plate: e.target.value })} /></Field>
          <Field label="Make and model"><input required className={inputCls} value={f.make_model} onChange={(e) => setF({ ...f, make_model: e.target.value })} /></Field>
          <Field label="Battery capacity (kWh)"><input required type="number" min={1} step="0.01" className={inputCls} value={f.battery_capacity_kwh} onChange={(e) => setF({ ...f, battery_capacity_kwh: e.target.value })} /></Field>
          <Field label="Charging connector"
            hint={n > 0 ? `${n} ports in the network accept ${f.supported_connector}.` : `No port in the network has a ${f.supported_connector} connector yet, so this vehicle could not charge anywhere.`}>
            <select className={inputCls} value={f.supported_connector} onChange={(e) => setF({ ...f, supported_connector: e.target.value as Connector })}>
              {CONNECTORS.map((c) => <option key={c} value={c}>{c} ({portsFor(c)} ports)</option>)}
            </select>
          </Field>
          <p className="rounded-md bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
            A charge session only starts when the connector matches the port. The database trigger rejects any mismatch.
          </p>
          <div className="flex gap-2">
            <Btn type="submit" variant="primary"><Plus size={14} /> {editing ? "Save changes" : "Link vehicle"}</Btn>
            {editing && <Btn type="button" onClick={() => { setEditing(null); setF(blank); }}>Cancel</Btn>}
          </div>
        </form>
      </Card>
      <Card title={`Vehicles (${rows.length})`}>
        <Table head={["Plate", "Model", "Owner", "Battery", "Connector", "Compatible ports", ""]}>
          {rows.map((v) => (
            <tr key={v.vehicle_id}>
              <td className="px-3 py-2 font-medium text-slate-100">{v.license_plate}</td>
              <td className="px-3 py-2">{v.make_model}</td>
              <td className="px-3 py-2 text-slate-400">{v.owner_name}</td>
              <td className="px-3 py-2">{v.battery_capacity_kwh} kWh</td>
              <td className="px-3 py-2"><Badge tone="info">{v.supported_connector}</Badge></td>
              <td className="px-3 py-2"><Badge tone={v.compatible_ports ? "ok" : "bad"}>{v.compatible_ports}</Badge></td>
              <td className="px-3 py-2">
                <div className="flex justify-end gap-1.5">
                  <Btn className="!px-2" title="Edit" aria-label="Edit vehicle" onClick={() => edit(v)}><Pencil size={14} /></Btn>
                  <Btn variant="danger" className="!px-2" title="Delete" aria-label="Delete vehicle"
                    onClick={() => confirmDelete(v.license_plate) && void run(() => api.del(`/vehicles/${v.vehicle_id}`), "Vehicle deleted")}><Trash2 size={14} /></Btn>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- tariffs */
function TariffsTab({ notify }: { notify: Notify }) {
  const [rows, reload] = useRows<Tariff>("/tariffs", notify);
  const run = useRunner(notify, reload);
  const blank = { plan_name: "", base_rate_per_kwh: "18", peak_multiplier: "1.5", idle_fee_per_min: "0.5" };
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<number | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const payload = { plan_name: f.plan_name, base_rate_per_kwh: Number(f.base_rate_per_kwh),
      peak_multiplier: Number(f.peak_multiplier), idle_fee_per_min: Number(f.idle_fee_per_min) };
    const ok = editing
      ? await run(() => api.put(`/tariffs/${editing}`, payload), "Tariff updated")
      : await run(() => api.post("/tariffs", payload), "Tariff created");
    if (ok) { setF(blank); setEditing(null); }
  };
  const edit = (t: Tariff) => {
    setEditing(t.tariff_id);
    setF({ plan_name: t.plan_name, base_rate_per_kwh: String(t.base_rate_per_kwh),
      peak_multiplier: String(t.peak_multiplier), idle_fee_per_min: String(t.idle_fee_per_min) });
  };
  const peakRate = Number(f.base_rate_per_kwh) * Number(f.peak_multiplier);

  return (
    <div className="grid gap-5 xl:grid-cols-[22rem_1fr]">
      <Card title={editing ? "Edit tariff plan" : "New tariff plan"} icon={<CircleDollarSign size={16} />}>
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <Field label="Plan name"><input required className={inputCls} value={f.plan_name} onChange={(e) => setF({ ...f, plan_name: e.target.value })} /></Field>
          <Field label="Base rate (₹ per kWh)"><input required type="number" min="0.01" step="0.01" className={inputCls} value={f.base_rate_per_kwh} onChange={(e) => setF({ ...f, base_rate_per_kwh: e.target.value })} /></Field>
          <Field label="Peak multiplier" hint={`Applies between 18:00 and 22:00. Peak rate: ${inr(peakRate || 0)} per kWh.`}>
            <input required type="number" min={1} max={10} step="0.05" className={inputCls} value={f.peak_multiplier} onChange={(e) => setF({ ...f, peak_multiplier: e.target.value })} />
          </Field>
          <Field label="Idle fee (₹ per minute)" hint="Charged for time spent plugged in after the energy is delivered.">
            <input required type="number" min={0} step="0.05" className={inputCls} value={f.idle_fee_per_min} onChange={(e) => setF({ ...f, idle_fee_per_min: e.target.value })} />
          </Field>
          <div className="flex gap-2">
            <Btn type="submit" variant="primary"><Plus size={14} /> {editing ? "Save changes" : "Create plan"}</Btn>
            {editing && <Btn type="button" onClick={() => { setEditing(null); setF(blank); }}>Cancel</Btn>}
          </div>
        </form>
      </Card>
      <Card title={`Tariff plans (${rows.length})`}>
        <Table head={["Plan", "Base rate", "Peak multiplier", "Peak rate", "Idle fee", ""]}>
          {rows.map((t) => (
            <tr key={t.tariff_id}>
              <td className="px-3 py-2 font-medium text-slate-100">{t.plan_name}</td>
              <td className="px-3 py-2">{inr(t.base_rate_per_kwh)}/kWh</td>
              <td className="px-3 py-2">×{t.peak_multiplier.toFixed(2)}</td>
              <td className="px-3 py-2">{inr(t.base_rate_per_kwh * t.peak_multiplier)}/kWh</td>
              <td className="px-3 py-2">{inr(t.idle_fee_per_min)}/min</td>
              <td className="px-3 py-2">
                <div className="flex justify-end gap-1.5">
                  <Btn className="!px-2" title="Edit" aria-label="Edit tariff" onClick={() => edit(t)}><Pencil size={14} /></Btn>
                  <Btn variant="danger" className="!px-2" title="Delete" aria-label="Delete tariff"
                    onClick={() => confirmDelete(t.plan_name) && void run(() => api.del(`/tariffs/${t.tariff_id}`), "Tariff deleted")}><Trash2 size={14} /></Btn>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------- tabs */
const TABS = [["users", "Users"], ["vehicles", "Vehicles"], ["tariffs", "Tariffs"]] as const;

export default function Manager({ notify }: { notify: Notify }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("users");
  return (
    <div className="space-y-5">
      <div role="tablist" className="inline-flex rounded-lg border border-line bg-panel p-1">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${tab === id ? "bg-sky-500 text-slate-950" : "text-slate-300 hover:bg-white/5"}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === "users" && <UsersTab notify={notify} />}
      {tab === "vehicles" && <VehiclesTab notify={notify} />}
      {tab === "tariffs" && <TariffsTab notify={notify} />}
      <Card title="Live backend log">
        <ActivityFeed entities={["user", "vehicle", "tariff"]} limit={8} />
      </Card>
    </div>
  );
}
