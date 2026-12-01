import random

from fastapi import APIRouter, HTTPException, Query

from ..db import tx
from ..load_manager import MIN_WALLET_TO_START
from ..schemas import EndSession, StartSession
from ..services import SESSION_SELECT, abort_session, end_session, get_session, start_session

router = APIRouter(prefix="/api", tags=["sessions"])


@router.get("/sessions")
def list_sessions(status: str | None = Query(None, pattern="^(Active|Completed|Aborted)$"),
                  limit: int = Query(50, ge=1, le=500)):
    with tx() as cur:
        cur.execute(SESSION_SELECT + " WHERE (%(s)s IS NULL OR cs.session_status = %(s)s) "
                    "ORDER BY cs.start_time DESC LIMIT %(l)s", {"s": status, "l": limit})
        return cur.fetchall()


@router.post("/sessions/start", status_code=201)
def api_start(b: StartSession):
    with tx() as cur:
        return start_session(cur, b.port_id, b.vehicle_id, b.tariff_id, b.start_battery_pct)


@router.post("/sessions/{session_id}/end")
def api_end(session_id: int, b: EndSession):
    with tx() as cur:
        return end_session(cur, session_id, b.end_battery_pct, b.simulate_elapsed_minutes)


@router.post("/sessions/{session_id}/abort")
def api_abort(session_id: int):
    with tx() as cur:
        return abort_session(cur, session_id)


@router.get("/sessions/{session_id}")
def api_get(session_id: int):
    with tx() as cur:
        return get_session(cur, session_id)


# ------------------------------------------------------------------ simulator
@router.post("/simulator/start", status_code=201)
def simulate_start(station_id: int | None = None):
    """Pick a random free port + a compatible idle vehicle whose owner can pay, and start a session."""
    with tx() as cur:
        cur.execute("""SELECT p.port_id, v.vehicle_id
                         FROM charger_port p
                         JOIN charging_station s ON s.station_id = p.station_id AND s.is_active
                         JOIN vehicle v ON v.supported_connector = p.connector_type
                         JOIN ev_user u ON u.user_id = v.user_id AND u.wallet_balance >= %(w)s
                        WHERE p.status = 'Available'
                          AND (%(st)s IS NULL OR p.station_id = %(st)s)
                          AND NOT EXISTS (SELECT 1 FROM charging_session x
                                           WHERE x.vehicle_id = v.vehicle_id AND x.session_status = 'Active')
                        ORDER BY RAND() LIMIT 1""", {"w": MIN_WALLET_TO_START, "st": station_id})
        pair = cur.fetchone()
        if not pair:
            raise HTTPException(409, "No eligible pair: needs an Available port and a compatible idle EV "
                                     "whose wallet is funded. Free a port or top up a wallet.")
        cur.execute("SELECT tariff_id FROM tariff_plan ORDER BY RAND() LIMIT 1")
        tariff = cur.fetchone()
        if not tariff:
            raise HTTPException(409, "Create a tariff plan first")
        session = start_session(cur, pair["port_id"], pair["vehicle_id"], tariff["tariff_id"], random.randint(5, 45))
        return {"session": session}


@router.post("/simulator/stop")
def simulate_stop(station_id: int | None = None):
    """End a random Active session at a random higher battery level, as if it had run 15-75 minutes."""
    with tx() as cur:
        cur.execute("""SELECT cs.session_id, cs.start_battery_pct
                         FROM charging_session cs JOIN charger_port p ON p.port_id = cs.port_id
                        WHERE cs.session_status = 'Active' AND (%(st)s IS NULL OR p.station_id = %(st)s)
                        ORDER BY RAND() LIMIT 1""", {"st": station_id})
        row = cur.fetchone()
        if not row:
            raise HTTPException(409, "No active sessions to stop")
        end_pct = random.randint(min(row["start_battery_pct"] + 10, 100), 100)
        session = end_session(cur, row["session_id"], end_pct, round(random.uniform(15, 75), 1))
        return {"session": session}
