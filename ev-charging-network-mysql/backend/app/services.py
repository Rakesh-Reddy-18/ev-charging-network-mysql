"""Session lifecycle: start (validate + throttle), end (bill + wallet + re-balance), abort."""
from datetime import timedelta
from typing import Any

from fastapi import HTTPException

from .activity import log_event
from .load_manager import (MIN_WALLET_TO_START, active_rows, compute_allocations, lock_station,
                           rebalance_station, summary, write_allocations)

SESSION_SELECT = """
SELECT cs.session_id, cs.port_id, cs.vehicle_id, cs.tariff_id, cs.start_time, cs.end_time,
       cs.start_battery_pct, cs.end_battery_pct, cs.energy_consumed_kwh, cs.allocated_power_kw,
       cs.total_cost, cs.session_status,
       p.serial_number, p.connector_type, p.max_power_kw,
       st.station_id, st.name AS station_name,
       v.license_plate, v.make_model, u.user_id, u.full_name AS user_name, tp.plan_name
FROM charging_session cs
JOIN charger_port p       ON p.port_id = cs.port_id
JOIN charging_station st  ON st.station_id = p.station_id
JOIN vehicle v            ON v.vehicle_id = cs.vehicle_id
JOIN ev_user u            ON u.user_id = v.user_id
JOIN tariff_plan tp       ON tp.tariff_id = cs.tariff_id
"""


def get_session(cur, session_id: int) -> dict[str, Any]:
    cur.execute(SESSION_SELECT + " WHERE cs.session_id = %s", (session_id,))
    row = cur.fetchone()
    if not row:
        raise HTTPException(404, "Session not found")
    return row


def _station_of_session(cur, session_id: int) -> int:
    cur.execute("SELECT p.station_id FROM charging_session cs JOIN charger_port p ON p.port_id = cs.port_id "
                "WHERE cs.session_id = %s", (session_id,))
    row = cur.fetchone()
    if not row:
        raise HTTPException(404, "Session not found")
    return row["station_id"]


def start_session(cur, port_id: int, vehicle_id: int, tariff_id: int, start_pct: int) -> dict[str, Any]:
    cur.execute("SELECT p.station_id, p.max_power_kw, s.max_grid_capacity_kw AS cap "
                "FROM charger_port p JOIN charging_station s ON s.station_id = p.station_id "
                "WHERE p.port_id = %s", (port_id,))
    port = cur.fetchone()
    if not port:
        raise HTTPException(404, "Port not found")
    station_id, cap = port["station_id"], port["cap"]
    lock_station(cur, station_id)

    cur.execute("SELECT u.wallet_balance FROM vehicle v JOIN ev_user u ON u.user_id = v.user_id "
                "WHERE v.vehicle_id = %s", (vehicle_id,))
    owner = cur.fetchone()
    if not owner:
        raise HTTPException(404, "Vehicle not found")
    if owner["wallet_balance"] < MIN_WALLET_TO_START:
        raise HTTPException(402, f"Wallet balance below the ₹{MIN_WALLET_TO_START:.0f} minimum needed to start a session")

    # Throttle first: work out everyone's share including the newcomer (key 0), lower the running
    # sessions, then insert the new one with its share. The grid cap holds at every step.
    rows = active_rows(cur, station_id)
    demands = {r["session_id"]: r["max_power_kw"] for r in rows}
    demands[0] = port["max_power_kw"]
    new = compute_allocations(demands, cap)
    changed = write_allocations(cur, rows, new)

    # Triggers validate connector / availability / cap and mark the port Occupied.
    cur.execute("INSERT INTO charging_session (port_id, vehicle_id, tariff_id, start_battery_pct, allocated_power_kw) "
                "VALUES (%s, %s, %s, %s, %s)", (port_id, vehicle_id, tariff_id, start_pct, new[0]))
    session_id = cur.lastrowid
    balance = summary(station_id, cap, sum(demands.values()), new, changed)
    s = get_session(cur, session_id)
    log_event(cur, "SESSION_START", "session", session_id,
              f"{s['license_plate']} started on {s['serial_number']} at {s['station_name']} "
              f"from {start_pct}%, allocated {s['allocated_power_kw']:.2f} kW"
              + (" (station throttled)" if balance["throttled"] else ""),
              {"session": s, "station_load": balance})
    return s


def end_session(cur, session_id: int, end_pct: int, elapsed_minutes: float | None = None) -> dict[str, Any]:
    station_id = _station_of_session(cur, session_id)
    lock_station(cur, station_id)
    cur.execute(
        """SELECT cs.session_status, cs.start_time, cs.start_battery_pct, cs.allocated_power_kw,
                  v.battery_capacity_kwh, v.user_id,
                  tp.base_rate_per_kwh, tp.peak_multiplier, tp.idle_fee_per_min
             FROM charging_session cs
             JOIN vehicle v ON v.vehicle_id = cs.vehicle_id
             JOIN tariff_plan tp ON tp.tariff_id = cs.tariff_id
            WHERE cs.session_id = %s""", (session_id,))
    s = cur.fetchone()
    if s["session_status"] != "Active":
        raise HTTPException(409, f"Session is already {s['session_status']}")
    if end_pct <= s["start_battery_pct"]:
        raise HTTPException(422, f"end_battery_pct must be greater than start_battery_pct ({s['start_battery_pct']}%)")

    cur.execute("SELECT NOW(6) AS ts")
    end_time = cur.fetchone()["ts"]
    start_time = end_time - timedelta(minutes=elapsed_minutes) if elapsed_minutes else s["start_time"]

    energy = round((end_pct - s["start_battery_pct"]) / 100 * s["battery_capacity_kwh"], 2)
    cur.execute("SELECT fn_peak_fraction(%(a)s, %(b)s) AS peak_fraction, "
                "fn_energy_cost(%(e)s, %(a)s, %(b)s, %(base)s, %(mult)s) AS energy_cost, "
                "fn_idle_cost(%(e)s, %(a)s, %(b)s, %(alloc)s, %(idle)s) AS idle_cost",
                {"a": start_time, "b": end_time, "e": energy, "base": s["base_rate_per_kwh"],
                 "mult": s["peak_multiplier"], "alloc": s["allocated_power_kw"], "idle": s["idle_fee_per_min"]})
    cost = cur.fetchone()
    total = round(cost["energy_cost"] + cost["idle_cost"], 2)

    cur.execute("SELECT wallet_balance FROM ev_user WHERE user_id = %s FOR UPDATE", (s["user_id"],))
    wallet = cur.fetchone()["wallet_balance"]
    if wallet < total:
        raise HTTPException(402, f"Insufficient wallet balance: session costs ₹{total:.2f}, "
                                 f"wallet holds ₹{wallet:.2f}. Top up the wallet, then end the session again.")

    cur.execute("""UPDATE charging_session
                      SET start_time = %s, end_time = %s, end_battery_pct = %s, energy_consumed_kwh = %s,
                          total_cost = %s, session_status = 'Completed'
                    WHERE session_id = %s""",
                (start_time, end_time, end_pct, energy, total, session_id))   # trigger frees the port
    cur.execute("UPDATE ev_user SET wallet_balance = wallet_balance - %s WHERE user_id = %s", (total, s["user_id"]))
    balance = rebalance_station(cur, station_id)   # scale the remaining sessions back up
    billing = {"peak_fraction": cost["peak_fraction"], "energy_cost": cost["energy_cost"],
               "idle_cost": cost["idle_cost"]}
    out = get_session(cur, session_id)
    log_event(cur, "SESSION_END", "session", session_id,
              f"{out['license_plate']} finished: {energy:.2f} kWh, billed ₹{total:.2f} "
              f"(wallet {wallet:.2f} -> {wallet - total:.2f})",
              {"session": out, "billing": billing, "station_load": balance})
    return {**out, "billing": billing}


def abort_session(cur, session_id: int) -> dict[str, Any]:
    station_id = _station_of_session(cur, session_id)
    lock_station(cur, station_id)
    cur.execute("SELECT session_status FROM charging_session WHERE session_id = %s", (session_id,))
    if cur.fetchone()["session_status"] != "Active":
        raise HTTPException(409, "Only Active sessions can be aborted")
    cur.execute("UPDATE charging_session SET session_status = 'Aborted', end_time = NOW(6), "
                "energy_consumed_kwh = 0, total_cost = 0 WHERE session_id = %s", (session_id,))
    balance = rebalance_station(cur, station_id)
    s = get_session(cur, session_id)
    log_event(cur, "SESSION_ABORT", "session", session_id,
              f"{s['license_plate']} session aborted on {s['serial_number']} (no charge)",
              {"session": s, "station_load": balance})
    return s
