export type Connector = "CCS2" | "Type-2" | "CHAdeMO";
export type PortStatus = "Available" | "Occupied" | "Faulted" | "Maintenance";
export type Notify = (msg: string, kind?: "ok" | "err") => void;

export interface LiveSession {
  session_id: number; station_id: number; port_id: number; serial_number: string;
  connector_type: Connector; max_power_kw: number; allocated_power_kw: number;
  start_battery_pct: number; start_time: string; license_plate: string; make_model: string;
  full_name: string; elapsed_min: number;
}
export interface StationLoad {
  station_id: number; name: string; location_address: string; max_grid_capacity_kw: number;
  is_active: boolean; allocated_kw: number; demand_kw: number; active_sessions: number;
  total_ports: number; utilization_pct: number; throttle_factor: number; throttled: boolean;
  sessions: LiveSession[];
}
export interface MatrixPort {
  port_id: number; station_id: number; serial_number: string; connector_type: Connector;
  max_power_kw: number; status: PortStatus; session_id: number | null;
  allocated_power_kw: number | null; license_plate: string | null;
}
export interface MatrixStation {
  station_id: number; name: string; location_address: string; max_grid_capacity_kw: number;
  is_active: boolean; ports: MatrixPort[];
}
export interface SessionRow {
  session_id: number; port_id: number; vehicle_id: number; tariff_id: number; start_time: string;
  end_time: string | null; start_battery_pct: number; end_battery_pct: number | null;
  energy_consumed_kwh: number; allocated_power_kw: number | null; total_cost: number;
  session_status: "Active" | "Completed" | "Aborted"; serial_number: string; connector_type: Connector;
  station_name: string; license_plate: string; make_model: string; user_name: string; plan_name: string;
}
export interface User {
  user_id: number; full_name: string; email: string; phone: string | null; wallet_balance: number;
  created_at: string; vehicle_count: number;
}
export interface Vehicle {
  vehicle_id: number; user_id: number; license_plate: string; make_model: string;
  battery_capacity_kwh: number; supported_connector: Connector; owner_name: string; compatible_ports: number;
}
export interface Tariff {
  tariff_id: number; plan_name: string; base_rate_per_kwh: number; peak_multiplier: number; idle_fee_per_min: number;
}
export interface Report<T> { name: string; query: string; rows: T[] }
export interface RevenueRow {
  station_id: number; station_name: string; ports: number; completed_sessions: number;
  total_energy_kwh: number; total_revenue: number; avg_session_energy_kwh: number; avg_session_revenue: number;
}
export interface CongestionRow {
  station_id: number; station_name: string; location_address: string; total_ports: number;
  peak_concurrent_ports: number; peak_utilization_pct: number;
}
export interface HealthRow {
  station_id: number; station_name: string; connector_type: Connector; total_ports: number;
  faulted_ports: number; fault_rate_pct: number; avg_session_minutes: number | null; total_revenue: number;
}

export interface ActivityEntry {
  log_id: number; created_at: string; action: string; entity: string; entity_id: number | null;
  summary: string; details: Record<string, unknown> | null;
}
