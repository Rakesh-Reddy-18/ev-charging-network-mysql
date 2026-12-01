from fastapi import APIRouter, HTTPException

from ..activity import log_event
from ..db import tx
from ..load_manager import load_snapshot, lock_station, rebalance_station
from ..schemas import PortStatusIn, StationPatch

router = APIRouter(prefix="/api", tags=["network"])


@router.get("/stations/load")
def stations_load():
    """Live grid load per station: allocated vs requested kW, throttle factor and the active sessions."""
    with tx() as cur:
        return load_snapshot(cur)


@router.get("/stations/matrix")
def stations_matrix():
    with tx() as cur:
        cur.execute("SELECT station_id, name, location_address, max_grid_capacity_kw, is_active "
                    "FROM charging_station ORDER BY station_id")
        stations = cur.fetchall()
        cur.execute("""SELECT p.port_id, p.station_id, p.serial_number, p.connector_type, p.max_power_kw, p.status,
                              cs.session_id, cs.allocated_power_kw, v.license_plate
                         FROM charger_port p
                         LEFT JOIN charging_session cs ON cs.port_id = p.port_id AND cs.session_status = 'Active'
                         LEFT JOIN vehicle v ON v.vehicle_id = cs.vehicle_id
                        ORDER BY p.port_id""")
        ports = cur.fetchall()
    for s in stations:
        s["is_active"] = bool(s["is_active"])
        s["ports"] = [p for p in ports if p["station_id"] == s["station_id"]]
    return stations


@router.patch("/stations/{station_id}")
def patch_station(station_id: int, body: StationPatch):
    with tx() as cur:
        lock_station(cur, station_id)
        cur.execute("SELECT max_grid_capacity_kw, is_active FROM charging_station WHERE station_id = %s", (station_id,))
        old = cur.fetchone()
        if not old:
            raise HTTPException(404, "Station not found")
        new_cap = body.max_grid_capacity_kw if body.max_grid_capacity_kw is not None else old["max_grid_capacity_kw"]
        active = body.is_active if body.is_active is not None else bool(old["is_active"])
        if new_cap < old["max_grid_capacity_kw"]:
            balance = rebalance_station(cur, station_id, new_cap)    # lower the sessions first...
            cur.execute("UPDATE charging_station SET max_grid_capacity_kw = %s, is_active = %s WHERE station_id = %s",
                        (new_cap, active, station_id))              # ...then lower the cap
        else:
            cur.execute("UPDATE charging_station SET max_grid_capacity_kw = %s, is_active = %s WHERE station_id = %s",
                        (new_cap, active, station_id))              # raise the cap first...
            balance = rebalance_station(cur, station_id)            # ...then let sessions speed up
        row = {"station_id": station_id, "max_grid_capacity_kw": new_cap, "is_active": active, "rebalance": balance}
        log_event(cur, "UPDATE", "station", station_id,
                  f"Station #{station_id}: grid cap {new_cap:.0f} kW, {'active' if active else 'inactive'}", row)
        return row


def apply_port_status(cur, port_id: int, target: str | None) -> dict:
    cur.execute("SELECT station_id, serial_number FROM charger_port WHERE port_id = %s", (port_id,))
    row = cur.fetchone()
    if not row:
        raise HTTPException(404, "Port not found")
    station_id = row["station_id"]
    lock_station(cur, station_id)
    cur.execute("SELECT status FROM charger_port WHERE port_id = %s", (port_id,))
    current = cur.fetchone()["status"]
    if target is None:                                         # toggle-fault shortcut
        target = "Available" if current == "Faulted" else "Faulted"
    if target == "Occupied":
        raise HTTPException(422, "'Occupied' is managed automatically by charging sessions")

    aborted: list[int] = []
    if target in ("Faulted", "Maintenance"):
        cur.execute("SELECT session_id FROM charging_session WHERE port_id = %s AND session_status = 'Active'", (port_id,))
        aborted = [r["session_id"] for r in cur.fetchall()]
        if aborted:
            cur.execute("UPDATE charging_session SET session_status = 'Aborted', end_time = NOW(6), "
                        "energy_consumed_kwh = 0, total_cost = 0 WHERE port_id = %s AND session_status = 'Active'",
                        (port_id,))
    elif current == "Occupied":
        raise HTTPException(409, "Port has an active session - fault it or abort the session first")

    cur.execute("UPDATE charger_port SET status = %s WHERE port_id = %s", (target, port_id))
    rebalance_station(cur, station_id)
    msg = f"Port set to {target}"
    if aborted:
        msg += f"; aborted {len(aborted)} active session(s) and re-balanced the station"
    log_event(cur, "PORT_STATUS", "port", port_id, f"{row['serial_number']}: {current} -> {target}"
              + (f"; aborted session(s) {aborted}" if aborted else ""),
              {"from": current, "to": target, "aborted_session_ids": aborted})
    return {"port_id": port_id, "status": target, "aborted_session_ids": aborted, "message": msg}


@router.post("/ports/{port_id}/toggle-fault")
def toggle_fault(port_id: int):
    with tx() as cur:
        return apply_port_status(cur, port_id, None)


@router.put("/ports/{port_id}/status")
def set_port_status(port_id: int, body: PortStatusIn):
    with tx() as cur:
        return apply_port_status(cur, port_id, body.status)
