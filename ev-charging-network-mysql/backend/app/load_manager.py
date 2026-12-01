"""Dynamic Load Balancing Engine.

Every Active session at a station *requests* its port's max_power_kw. If the total request fits under the
station's max_grid_capacity_kw nobody is throttled; otherwise every session is scaled down by the same factor
(cap / total_request), rounded DOWN to 0.01 kW so the cap can never be exceeded. Running the same routine
after a session ends (or a port faults) scales the remaining sessions back up automatically.

Allocation changes are written decreases-first, so the station total never exceeds the cap at any step;
the BEFORE INSERT/UPDATE triggers in schema.sql enforce that in the database as well.
"""
import math
from typing import Any

MIN_WALLET_TO_START = 100.0


def _floor2(x: float) -> float:
    return math.floor(x * 100 + 1e-9) / 100


def compute_allocations(demands: dict[int, float], cap: float) -> dict[int, float]:
    total = sum(demands.values())
    if total <= cap:
        return {k: round(v, 2) for k, v in demands.items()}
    scale = cap / total
    return {k: _floor2(v * scale) for k, v in demands.items()}


def lock_station(cur, station_id: int) -> None:
    """Serialise all load-changing operations on one station (row lock held until commit)."""
    cur.execute("SELECT station_id FROM charging_station WHERE station_id = %s FOR UPDATE", (station_id,))


def active_rows(cur, station_id: int) -> list[dict[str, Any]]:
    cur.execute(
        """SELECT cs.session_id, cs.allocated_power_kw AS current_kw, p.max_power_kw
             FROM charging_session cs JOIN charger_port p ON p.port_id = cs.port_id
            WHERE p.station_id = %s AND cs.session_status = 'Active'
            ORDER BY cs.session_id""", (station_id,))
    return cur.fetchall()


def write_allocations(cur, rows: list[dict[str, Any]], new: dict[int, float]) -> int:
    """Apply new allocations to existing sessions, lowering before raising."""
    todo = [(new[r["session_id"]] - (r["current_kw"] or 0), r["session_id"], new[r["session_id"]])
            for r in rows if r["current_kw"] is None or abs(new[r["session_id"]] - r["current_kw"]) > 0.001]
    for _, sid, target in sorted(todo):
        cur.execute("UPDATE charging_session SET allocated_power_kw = %s WHERE session_id = %s", (target, sid))
    return len(todo)


def summary(station_id: int, cap: float, demand: float, new: dict[int, float], changed: int) -> dict[str, Any]:
    return {"station_id": station_id, "cap_kw": cap, "demand_kw": demand,
            "allocated_kw": round(sum(new.values()), 2), "sessions_adjusted": changed,
            "throttled": demand > cap + 0.001}


def rebalance_station(cur, station_id: int, cap: float | None = None) -> dict[str, Any]:
    if cap is None:
        cur.execute("SELECT max_grid_capacity_kw FROM charging_station WHERE station_id = %s", (station_id,))
        cap = cur.fetchone()["max_grid_capacity_kw"]
    rows = active_rows(cur, station_id)
    new = compute_allocations({r["session_id"]: r["max_power_kw"] for r in rows}, cap)
    changed = write_allocations(cur, rows, new)
    return summary(station_id, cap, sum(r["max_power_kw"] for r in rows), new, changed)


SQL_LOAD = """
SELECT s.station_id, s.name, s.location_address, s.max_grid_capacity_kw, s.is_active,
       COALESCE(SUM(cs.allocated_power_kw), 0)                                        AS allocated_kw,
       COALESCE(SUM(CASE WHEN cs.session_id IS NOT NULL THEN p.max_power_kw END), 0)  AS demand_kw,
       COUNT(cs.session_id)                                                           AS active_sessions,
       COUNT(DISTINCT p.port_id)                                                      AS total_ports
FROM charging_station s
LEFT JOIN charger_port p      ON p.station_id = s.station_id
LEFT JOIN charging_session cs ON cs.port_id = p.port_id AND cs.session_status = 'Active'
GROUP BY s.station_id
ORDER BY s.station_id
"""

SQL_ACTIVE = """
SELECT cs.session_id, p.station_id, p.port_id, p.serial_number, p.connector_type, p.max_power_kw,
       cs.allocated_power_kw, cs.start_battery_pct, cs.start_time,
       v.license_plate, v.make_model, u.full_name,
       ROUND(TIMESTAMPDIFF(SECOND, cs.start_time, NOW(6)) / 60, 1) AS elapsed_min
FROM charging_session cs
JOIN charger_port p ON p.port_id = cs.port_id
JOIN vehicle v      ON v.vehicle_id = cs.vehicle_id
JOIN ev_user u      ON u.user_id = v.user_id
WHERE cs.session_status = 'Active'
ORDER BY cs.session_id
"""


def load_snapshot(cur) -> list[dict[str, Any]]:
    cur.execute(SQL_LOAD)
    stations = cur.fetchall()
    cur.execute(SQL_ACTIVE)
    by_station: dict[int, list] = {}
    for s in cur.fetchall():
        by_station.setdefault(s["station_id"], []).append(s)
    for st in stations:
        cap, alloc, demand = st["max_grid_capacity_kw"], st["allocated_kw"], st["demand_kw"]
        st["is_active"] = bool(st["is_active"])
        st["utilization_pct"] = round(100 * alloc / cap, 1)
        st["throttle_factor"] = round(alloc / demand, 4) if demand > 0 else 1.0
        st["throttled"] = demand > cap + 0.001
        st["sessions"] = by_station.get(st["station_id"], [])
    return stations
