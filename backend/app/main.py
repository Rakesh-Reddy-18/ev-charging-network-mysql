"""EV Charging Station Network & Dynamic Load Manager - FastAPI entrypoint (MySQL)."""
import re
from contextlib import asynccontextmanager

import pymysql
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .activity import ENSURE_SQL
from .db import tx
from .routers import accounts, activity, network, reports, sessions

FRIENDLY = {
    "uq_user_email": "That email is already registered.",
    "uq_vehicle_plate": "That license plate is already registered.",
    "uq_port_serial": "That charger serial number already exists.",
    "uq_tariff_name": "A tariff plan with that name already exists.",
    "uq_active_session_port": "This port already has an active session.",
    "uq_active_session_vehicle": "This vehicle is already charging in another session.",
}


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        with tx() as cur:
            cur.execute(ENSURE_SQL)   # makes upgrades painless: no manual migration needed
    except pymysql.MySQLError as exc:
        raise RuntimeError(
            f"Cannot reach the MySQL database ({exc}). Check DB_HOST / DB_USER / DB_PASSWORD in backend/.env "
            "and that schema.sql has been run in MySQL Workbench.") from exc
    yield


app = FastAPI(title="EV Charging Network & Dynamic Load Manager", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(pymysql.MySQLError)
async def _on_db_error(_: Request, exc: pymysql.MySQLError):
    code = exc.args[0] if exc.args and isinstance(exc.args[0], int) else 0
    msg = str(exc.args[1]) if len(exc.args) > 1 else str(exc)
    if code == 1644:                                   # SIGNAL from a trigger: business-rule violation
        return JSONResponse(status_code=409, content={"detail": msg})
    if code == 1062:                                   # duplicate key
        detail = next((t for k, t in FRIENDLY.items() if k in msg), "A record with the same unique value already exists.")
        return JSONResponse(status_code=409, content={"detail": detail})
    if code in (1451, 1452):                           # foreign key
        return JSONResponse(status_code=409, content={
            "detail": "Referenced record does not exist, or this record is still referenced by other data."})
    if code == 3819:                                   # CHECK constraint
        m = re.search(r"'(\w+)'", msg)
        return JSONResponse(status_code=422, content={"detail": f"Constraint '{m.group(1) if m else 'check'}' rejected the data."})
    if code in (1048, 1264, 1366, 1406):
        return JSONResponse(status_code=422, content={"detail": f"Invalid value: {msg}"})
    return JSONResponse(status_code=500, content={"detail": f"Database error {code}: {msg}"})


@app.get("/api/health", tags=["meta"])
def health():
    with tx() as cur:
        cur.execute("SELECT 1 AS ok")
        cur.fetchone()
    return {"status": "ok", "database": "connected"}


for r in (network.router, accounts.router, sessions.router, reports.router, activity.router):
    app.include_router(r)
