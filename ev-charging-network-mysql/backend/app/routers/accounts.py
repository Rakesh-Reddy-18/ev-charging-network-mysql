from fastapi import APIRouter, HTTPException

from ..activity import log_event
from ..db import tx
from ..schemas import TariffIn, TopUp, UserIn, UserUpdate, VehicleIn

router = APIRouter(prefix="/api", tags=["accounts"])

USER = "SELECT * FROM ev_user WHERE user_id = %s"
VEHICLE = "SELECT * FROM vehicle WHERE vehicle_id = %s"
TARIFF = "SELECT * FROM tariff_plan WHERE tariff_id = %s"


def _get(cur, sql: str, pk: int, what: str) -> dict:
    cur.execute(sql, (pk,))
    row = cur.fetchone()
    if not row:
        raise HTTPException(404, f"{what} not found")
    return row


# ---------------------------------------------------------------- users
@router.get("/users")
def list_users():
    with tx() as cur:
        cur.execute("""SELECT u.*, COUNT(v.vehicle_id) AS vehicle_count
                         FROM ev_user u LEFT JOIN vehicle v ON v.user_id = u.user_id
                        GROUP BY u.user_id ORDER BY u.user_id""")
        return cur.fetchall()


@router.post("/users", status_code=201)
def create_user(b: UserIn):
    with tx() as cur:
        cur.execute("INSERT INTO ev_user (full_name, email, phone, wallet_balance) VALUES (%s,%s,%s,%s)",
                    (b.full_name, b.email, b.phone, b.wallet_balance))
        row = _get(cur, USER, cur.lastrowid, "User")
        log_event(cur, "CREATE", "user", row["user_id"],
                  f"Registered user {row['full_name']} <{row['email']}> with wallet ₹{row['wallet_balance']:.2f}", row)
        return row


@router.put("/users/{user_id}")
def update_user(user_id: int, b: UserUpdate):
    with tx() as cur:
        _get(cur, USER, user_id, "User")
        cur.execute("UPDATE ev_user SET full_name=%s, email=%s, phone=%s WHERE user_id=%s",
                    (b.full_name, b.email, b.phone, user_id))
        row = _get(cur, USER, user_id, "User")
        log_event(cur, "UPDATE", "user", user_id, f"Updated user #{user_id}: {row['full_name']} <{row['email']}>", row)
        return row


@router.post("/users/{user_id}/topup")
def topup(user_id: int, b: TopUp):
    with tx() as cur:
        _get(cur, USER, user_id, "User")
        cur.execute("UPDATE ev_user SET wallet_balance = wallet_balance + %s WHERE user_id=%s", (b.amount, user_id))
        row = _get(cur, USER, user_id, "User")
        log_event(cur, "TOPUP", "user", user_id,
                  f"Added ₹{b.amount:.2f} to {row['full_name']}'s wallet (balance ₹{row['wallet_balance']:.2f})",
                  {"amount": b.amount, "balance": row["wallet_balance"]})
        return row


@router.delete("/users/{user_id}")
def delete_user(user_id: int):
    with tx() as cur:
        row = _get(cur, USER, user_id, "User")
        cur.execute("SELECT * FROM vehicle WHERE user_id=%s", (user_id,))
        vehicles = cur.fetchall()          # removed together with the user (ON DELETE CASCADE)
        cur.execute("DELETE FROM ev_user WHERE user_id=%s", (user_id,))
        log_event(cur, "DELETE", "user", user_id,
                  f"Deleted user {row['full_name']} <{row['email']}>"
                  + (f" and {len(vehicles)} vehicle(s)" if vehicles else ""),
                  {**row, "cascaded_vehicles": vehicles})
        return {"deleted": user_id}


# ---------------------------------------------------------------- vehicles
@router.get("/connectors")
def connector_counts():
    """How many charger ports exist per connector type (used for the vehicle compatibility hint)."""
    with tx() as cur:
        cur.execute("SELECT connector_type, COUNT(*) AS ports FROM charger_port GROUP BY connector_type ORDER BY 1")
        return cur.fetchall()


@router.get("/vehicles")
def list_vehicles():
    with tx() as cur:
        cur.execute("""SELECT v.*, u.full_name AS owner_name,
                              (SELECT COUNT(*) FROM charger_port p WHERE p.connector_type = v.supported_connector)
                                  AS compatible_ports
                         FROM vehicle v JOIN ev_user u ON u.user_id = v.user_id
                        ORDER BY v.vehicle_id""")
        return cur.fetchall()


@router.post("/vehicles", status_code=201)
def create_vehicle(b: VehicleIn):
    with tx() as cur:
        cur.execute("""INSERT INTO vehicle (user_id, license_plate, make_model, battery_capacity_kwh, supported_connector)
                       VALUES (%s,%s,%s,%s,%s)""",
                    (b.user_id, b.license_plate.strip().upper(), b.make_model, b.battery_capacity_kwh,
                     b.supported_connector))
        row = _get(cur, VEHICLE, cur.lastrowid, "Vehicle")
        log_event(cur, "CREATE", "vehicle", row["vehicle_id"],
                  f"Linked {row['license_plate']} ({row['make_model']}, {row['supported_connector']}) to user #{row['user_id']}", row)
        return row


@router.put("/vehicles/{vehicle_id}")
def update_vehicle(vehicle_id: int, b: VehicleIn):
    with tx() as cur:
        _get(cur, VEHICLE, vehicle_id, "Vehicle")
        cur.execute("""UPDATE vehicle SET user_id=%s, license_plate=%s, make_model=%s, battery_capacity_kwh=%s,
                              supported_connector=%s WHERE vehicle_id=%s""",
                    (b.user_id, b.license_plate.strip().upper(), b.make_model, b.battery_capacity_kwh,
                     b.supported_connector, vehicle_id))
        row = _get(cur, VEHICLE, vehicle_id, "Vehicle")
        log_event(cur, "UPDATE", "vehicle", vehicle_id, f"Updated vehicle {row['license_plate']} ({row['make_model']})", row)
        return row


@router.delete("/vehicles/{vehicle_id}")
def delete_vehicle(vehicle_id: int):
    with tx() as cur:
        row = _get(cur, VEHICLE, vehicle_id, "Vehicle")
        cur.execute("DELETE FROM vehicle WHERE vehicle_id=%s", (vehicle_id,))
        log_event(cur, "DELETE", "vehicle", vehicle_id, f"Deleted vehicle {row['license_plate']} ({row['make_model']})", row)
        return {"deleted": vehicle_id}


# ---------------------------------------------------------------- tariffs
@router.get("/tariffs")
def list_tariffs():
    with tx() as cur:
        cur.execute("SELECT * FROM tariff_plan ORDER BY tariff_id")
        return cur.fetchall()


@router.post("/tariffs", status_code=201)
def create_tariff(b: TariffIn):
    with tx() as cur:
        cur.execute("""INSERT INTO tariff_plan (plan_name, base_rate_per_kwh, peak_multiplier, idle_fee_per_min)
                       VALUES (%s,%s,%s,%s)""",
                    (b.plan_name, b.base_rate_per_kwh, b.peak_multiplier, b.idle_fee_per_min))
        row = _get(cur, TARIFF, cur.lastrowid, "Tariff plan")
        log_event(cur, "CREATE", "tariff", row["tariff_id"],
                  f"Created tariff {row['plan_name']}: ₹{row['base_rate_per_kwh']:.2f}/kWh, peak x{row['peak_multiplier']:.2f}", row)
        return row


@router.put("/tariffs/{tariff_id}")
def update_tariff(tariff_id: int, b: TariffIn):
    with tx() as cur:
        _get(cur, TARIFF, tariff_id, "Tariff plan")
        cur.execute("""UPDATE tariff_plan SET plan_name=%s, base_rate_per_kwh=%s, peak_multiplier=%s,
                              idle_fee_per_min=%s WHERE tariff_id=%s""",
                    (b.plan_name, b.base_rate_per_kwh, b.peak_multiplier, b.idle_fee_per_min, tariff_id))
        row = _get(cur, TARIFF, tariff_id, "Tariff plan")
        log_event(cur, "UPDATE", "tariff", tariff_id,
                  f"Updated tariff {row['plan_name']}: ₹{row['base_rate_per_kwh']:.2f}/kWh, peak x{row['peak_multiplier']:.2f}", row)
        return row


@router.delete("/tariffs/{tariff_id}")
def delete_tariff(tariff_id: int):
    with tx() as cur:
        row = _get(cur, TARIFF, tariff_id, "Tariff plan")
        cur.execute("DELETE FROM tariff_plan WHERE tariff_id=%s", (tariff_id,))
        log_event(cur, "DELETE", "tariff", tariff_id, f"Deleted tariff {row['plan_name']}", row)
        return {"deleted": tariff_id}
