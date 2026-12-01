-- =====================================================================
-- Demo script for MySQL Workbench: run each block (Ctrl+Enter runs the statement under the cursor)
-- after using the dashboard, to show the same data from the database side.
-- =====================================================================
USE ev_network;

-- 1) Data created / changed from the frontend
SELECT * FROM ev_user      ORDER BY user_id DESC;
SELECT * FROM vehicle      ORDER BY vehicle_id DESC;
SELECT * FROM tariff_plan  ORDER BY tariff_id;

-- 2) Activity log: every create / update / delete made through the dashboard
SELECT log_id, created_at, action, entity, entity_id, summary
FROM activity_log ORDER BY log_id DESC LIMIT 50;

-- 2b) Deleted records keep a full copy of their data
SELECT log_id, created_at, summary, details
FROM activity_log WHERE action = 'DELETE' ORDER BY log_id DESC;

-- 3) Live grid load per station: requested vs allocated (the load manager at work)
SELECT s.name,
       s.max_grid_capacity_kw                           AS cap_kw,
       COALESCE(SUM(p.max_power_kw), 0)                 AS requested_kw,
       COALESCE(SUM(cs.allocated_power_kw), 0)          AS allocated_kw,
       COUNT(cs.session_id)                             AS active_sessions
FROM charging_station s
LEFT JOIN charger_port p      ON p.station_id = s.station_id
LEFT JOIN charging_session cs ON cs.port_id = p.port_id AND cs.session_status = 'Active'
GROUP BY s.station_id, s.name, s.max_grid_capacity_kw;

-- 3b) Each active session with its throttled power
SELECT st.name AS station, p.serial_number, v.license_plate, p.max_power_kw AS requested_kw, cs.allocated_power_kw
FROM charging_session cs
JOIN charger_port p ON p.port_id = cs.port_id
JOIN charging_station st ON st.station_id = p.station_id
JOIN vehicle v ON v.vehicle_id = cs.vehicle_id
WHERE cs.session_status = 'Active' ORDER BY st.name, p.serial_number;

-- 4) Port states kept in sync by the triggers
SELECT status, COUNT(*) AS ports FROM charger_port GROUP BY status;

-- 5) The peak-hour tariff functions (18:00-22:00)
SELECT fn_peak_fraction('2026-01-05 21:50:00', '2026-01-05 22:10:00') AS peak_share;              -- 0.5
SELECT fn_energy_cost(30.00, '2026-01-05 21:50:00', '2026-01-05 22:10:00', 18.00, 1.50) AS cost;   -- 30 kWh x 18 x 1.25
SELECT fn_energy_cost(30.00, '2026-01-05 10:00:00', '2026-01-05 10:30:00', 18.00, 1.50) AS cost;   -- off-peak: 540.00

-- 6) The 3 mandatory reports are in queries.sql; the view can also be queried directly
SELECT * FROM station_health_revenue_view;

-- 7) Rule tests: each statement below is REJECTED by the database (run them one at a time)
-- Connector mismatch (vehicle 9 is CHAdeMO, port 1 is CCS2):
INSERT INTO charging_session (port_id, vehicle_id, tariff_id, start_battery_pct) VALUES (1, 9, 1, 10);
-- Port already occupied (take a port_id from section 4/3b that is in use, e.g. 13 in the seed data):
INSERT INTO charging_session (port_id, vehicle_id, tariff_id, start_battery_pct) VALUES (13, 4, 1, 10);
-- Battery percentage must stay below 100 (CHECK constraint):
UPDATE charging_session SET start_battery_pct = 100 WHERE session_status = 'Active' LIMIT 1;
-- Wallet can never be negative (CHECK constraint):
UPDATE ev_user SET wallet_balance = -1 WHERE user_id = 1;
-- Grid capacity can never be exceeded (trigger):
UPDATE charging_session SET allocated_power_kw = 500 WHERE session_status = 'Active' LIMIT 1;
-- Duplicate email (UNIQUE constraint):
INSERT INTO ev_user (full_name, email) VALUES ('Dup', 'aarav.sharma@example.com');
