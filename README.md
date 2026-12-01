# EV Charging Station Network & Dynamic Load Manager

MySQL 8 (shown in MySQL Workbench) + FastAPI (PyMySQL, raw SQL) + React 18 / Vite / TypeScript / Tailwind / Recharts / Lucide.
No Docker needed.

Requirements: **MySQL Server 8.0.16 or newer** (CHECK constraints are only enforced from 8.0.16), MySQL Workbench,
Python 3.10+, Node.js 20+.

## 1. Create the database in MySQL Workbench

1. Open MySQL Workbench and connect to your local server (use the `root` user).
2. **File > Open SQL Script**, choose `db/schema.sql`, and click the lightning bolt to run it.
3. **File > Open SQL Script**, choose `db/seed.sql`, and run it.
4. Right-click **SCHEMAS** and choose **Refresh All**. `ev_network` now has 7 tables, 1 view, 4 functions and 4 triggers.
5. Check it: `SELECT COUNT(*) FROM ev_network.charging_session;` returns 25.

Tip for your presentation: **Database > Reverse Engineer...** draws the ER diagram of `ev_network`.

## 2. Start the backend

```powershell
cd backend
copy .env.example .env          # then open .env and set DB_PASSWORD to your MySQL root password
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

If PowerShell blocks the activate script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.
API docs: http://localhost:8000/docs

## 3. Start the frontend (second PowerShell window)

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

## Showing the data in MySQL Workbench

Use the dashboard (create a user, delete a tariff, start a simulated charge), then run the blocks in
`db/workbench_demo.sql` in Workbench. They show the new rows, the **activity_log** (every create / update / delete,
including a full copy of deleted records), the live grid load, the tariff functions, and statements that the
database rejects (connector mismatch, negative wallet, grid-cap breach).
The three required reports are in `db/queries.sql`; run them one by one.

## Layout

```
db/
  schema.sql          tables, CHECK/UNIQUE/DEFAULT rules, triggers, stored functions, Station_Health_Revenue_View
  seed.sql            4 stations, 16 ports, 9 users/vehicles, 3 tariffs, 25 sessions (5 live, one station throttled)
  queries.sql         the 3 analytical queries; the API executes these exact blocks
  workbench_demo.sql  demo statements for the presentation
backend/app/
  main.py             app, error mapping (trigger/constraint violations -> 409/422)
  load_manager.py     dynamic load balancing engine + live load snapshot
  services.py         start / end / abort session (billing, wallet, state sync)
  activity.py         activity log: stored in activity_log and printed to the backend console
  routers/            network, accounts (CRUD), sessions (+simulator), reports, activity
frontend/src/views/   NetworkOverview, PortMatrix, Analytics, Manager, ActivityLog
```

## How the rules are enforced

| Rule | Where |
|------|-------|
| Battery %, wallet >= 0, enums | CHECK constraints |
| Unique serial / email / plate | UNIQUE constraints |
| `end_battery_pct > start_battery_pct AND <= 100` | `chk_end_battery` + API 422 |
| One active session per port and per vehicle | UNIQUE keys on generated columns (`active_port_key`, `active_vehicle_key`) |
| Vehicle connector must match the port; port must be Available | `trg_session_before_insert` |
| Start sets port Occupied; end/abort sets it Available | `trg_session_after_insert`, `trg_session_after_update` |
| Closed sessions are immutable | `trg_session_before_update` |
| Grid cap never exceeded | load manager + the same two BEFORE triggers reject any write over the cap |
| Peak-hour pricing (18:00-22:00) | stored functions `peak_minutes`, `fn_peak_fraction`, `fn_energy_cost`, `fn_idle_cost` |

**Load balancing.** Every active session requests its port's `max_power_kw`. If the total exceeds the station's
`max_grid_capacity_kw`, all sessions are scaled by the same factor (cap / total request, rounded down to 0.01 kW).
The newcomer's share is computed first and the running sessions are lowered before it is inserted, so the cap holds
at every step. The same routine runs after a session ends, a port faults, or the cap is edited, so sessions scale back
up automatically. Each operation takes a row lock on the station, so concurrent starts cannot oversubscribe the grid.

**Billing.** `energy = (end% - start%) x battery kWh`. The energy charge is blended by the share of the session inside
18:00-22:00: `kWh x base x (1 + peak_share x (multiplier - 1))`, so a session crossing 22:00 is partly peak-priced.
An idle fee applies to time beyond what the energy needed at the allocated power. The total is deducted from the
wallet; if the wallet is short, ending returns HTTP 402 and the session stays active until the user tops up.
Faulting a busy port aborts its session with no charge.

## Reports

| Endpoint | Query block |
|----------|-------------|
| `GET /api/reports/station-revenue` | `station_revenue` (3-table join, SUM/AVG per station) |
| `GET /api/reports/peak-congestion` | `peak_congestion` (nested subqueries, > 80% of ports busy at once, 18:00-22:00, last 30 days) |
| `GET /api/reports/health-view` | `health_view` over `Station_Health_Revenue_View` |

Seed data includes full-port peak evenings at Koramangala and Electronic City (flagged), and a 75% evening at
Whitefield (not flagged), so the report shows the 80% threshold working.

## Activity log

Every create, update and delete (users, vehicles, tariffs), wallet top-up, session start/end/abort, port status change
and station cap edit is stored in `activity_log` in the same transaction as the change, so a rejected request is never
logged. After the transaction commits the backend also prints the event to its console. The dashboard shows the log in
the **Activity log** view and under **Users, vehicles & tariffs**. API: `GET /api/activity?limit=100&entity=user,vehicle`.

## Troubleshooting

- *"Cannot reach the MySQL database"* when starting uvicorn: check `DB_PASSWORD` in `backend/.env` and that `schema.sql` was run.
- *Error 1418 when running schema.sql* (function creators): connect as `root`, or run `SET GLOBAL log_bin_trust_function_creators = 1;` once.
- *CHECK constraints seem ignored*: your server is older than 8.0.16. Upgrade MySQL.
- Times are stored as IST wall-clock (the backend and `seed.sql` set the session time zone to +05:30).
