-- Realistic seed data: 4 stations, 16 ports, 9 users/vehicles, 3 tariffs, 25 sessions
-- (18 completed, 2 aborted, 5 active). Dates are relative to "today" so the data always looks fresh.
USE ev_network;
SET time_zone = '+05:30';

INSERT INTO charging_station (station_id, name, location_address, latitude, longitude, max_grid_capacity_kw) VALUES
 (1, 'Koramangala EV Hub',          '80 Feet Rd, 4th Block, Koramangala, Bengaluru 560034',  12.935200, 77.624500, 150.00),
 (2, 'Whitefield Fast Charge Plaza','ITPL Main Rd, Whitefield, Bengaluru 560066',            12.969800, 77.750000, 200.00),
 (3, 'Electronic City Power Point', 'Hosur Rd, Electronic City Phase 1, Bengaluru 560100',   12.845200, 77.660200, 120.00),
 (4, 'Indiranagar Green Station',   '100 Feet Rd, Indiranagar, Bengaluru 560038',            12.978400, 77.640800, 100.00);

INSERT INTO charger_port (port_id, station_id, serial_number, connector_type, max_power_kw) VALUES
 ( 1, 1, 'KRM-CCS2-01', 'CCS2',    60.00), ( 2, 1, 'KRM-CCS2-02', 'CCS2',    60.00),
 ( 3, 1, 'KRM-T2-01',   'Type-2',  22.00), ( 4, 1, 'KRM-CHD-01',  'CHAdeMO', 50.00),
 ( 5, 2, 'WFD-CCS2-01', 'CCS2',   120.00), ( 6, 2, 'WFD-CCS2-02', 'CCS2',    60.00),
 ( 7, 2, 'WFD-T2-01',   'Type-2',  22.00), ( 8, 2, 'WFD-T2-02',   'Type-2',  22.00),
 ( 9, 3, 'ELC-CCS2-01', 'CCS2',    60.00), (10, 3, 'ELC-CCS2-02', 'CCS2',    60.00),
 (11, 3, 'ELC-CHD-01',  'CHAdeMO', 50.00), (12, 3, 'ELC-T2-01',   'Type-2',  22.00),
 (13, 4, 'IND-CCS2-01', 'CCS2',    60.00), (14, 4, 'IND-T2-01',   'Type-2',  22.00),
 (15, 4, 'IND-T2-02',   'Type-2',  22.00), (16, 4, 'IND-CHD-01',  'CHAdeMO', 50.00);

INSERT INTO ev_user (user_id, full_name, email, phone, wallet_balance) VALUES
 (1, 'Aarav Sharma',  'aarav.sharma@example.com',  '+91 98450 11001', 5000.00),
 (2, 'Priya Nair',    'priya.nair@example.com',    '+91 98450 11002', 4200.00),
 (3, 'Karthik Reddy', 'karthik.reddy@example.com', '+91 98450 11003', 8000.00),
 (4, 'Sneha Iyer',    'sneha.iyer@example.com',    '+91 98450 11004', 3500.00),
 (5, 'Rohan Gupta',   'rohan.gupta@example.com',   '+91 98450 11005', 6000.00),
 (6, 'Ananya Das',    'ananya.das@example.com',    '+91 98450 11006', 2500.00),
 (7, 'Vikram Rao',    'vikram.rao@example.com',    '+91 98450 11007', 4500.00),
 (8, 'Meera Pillai',  'meera.pillai@example.com',  '+91 98450 11008', 3800.00),
 (9, 'Imran Khan',    'imran.khan@example.com',    '+91 98450 11009', 5200.00);

INSERT INTO vehicle (vehicle_id, user_id, license_plate, make_model, battery_capacity_kwh, supported_connector) VALUES
 (1, 1, 'KA01EV1001', 'Tata Nexon EV Max',      40.50, 'CCS2'),
 (2, 2, 'KA03EV2002', 'MG ZS EV',               50.30, 'CCS2'),
 (3, 3, 'KA05EV3003', 'BYD Atto 3',             60.48, 'CCS2'),
 (4, 4, 'KA51EV4004', 'Mahindra XUV400',        39.40, 'CCS2'),
 (5, 5, 'KA02EV5005', 'Nissan Leaf',            40.00, 'CHAdeMO'),
 (6, 6, 'KA04EV6006', 'Tata Tiago EV (AC)',     24.00, 'Type-2'),
 (7, 7, 'KA06EV7007', 'Hyundai Kona Electric',  39.20, 'CCS2'),
 (8, 8, 'KA07EV8008', 'Renault Zoe',            52.00, 'Type-2'),
 (9, 9, 'KA08EV9009', 'Nissan e-NV200',         40.00, 'CHAdeMO');

INSERT INTO tariff_plan (tariff_id, plan_name, base_rate_per_kwh, peak_multiplier, idle_fee_per_min) VALUES
 (1, 'Standard',    18.00, 1.50, 0.50),
 (2, 'Peak-Surge',  22.00, 2.00, 1.00),
 (3, 'Fleet-Saver', 14.50, 1.25, 0.25);

-- 18 completed sessions. Energy, end time and cost are derived with the same stored functions the API uses.
-- Allocations on the peak evenings are throttled to the station grid cap (e.g. 150/192 = 0.78 at Koramangala).
DROP TEMPORARY TABLE IF EXISTS tmp_hist;
CREATE TEMPORARY TABLE tmp_hist (
    port_id INT, vehicle_id INT, tariff_id INT, day_off INT, clock TIME,
    s_pct INT, e_pct INT, alloc DECIMAL(7,2), idle_min INT
);
INSERT INTO tmp_hist VALUES
 -- Koramangala, 2 days ago: all 4 ports busy together in the evening peak (100% utilisation)
 ( 1, 1, 1, 2, '18:40', 20, 70,  46.87,  5),
 ( 2, 2, 1, 2, '18:50', 15, 65,  46.87,  4),
 ( 3, 6, 3, 2, '18:45', 30, 90,  17.18, 10),
 ( 4, 5, 1, 2, '18:55', 10, 60,  39.06,  3),
 -- Whitefield, 3 days ago: 3 of 4 ports busy in peak (75%, below the alert threshold)
 ( 5, 3, 1, 3, '19:00', 20, 90, 118.81,  5),
 ( 6, 4, 2, 3, '19:10', 20, 75,  59.40,  3),
 ( 7, 6, 3, 3, '19:20', 25, 85,  21.78,  0),
 -- Electronic City, 5 days ago: all 4 ports busy in peak
 ( 9, 3, 1, 5, '18:20', 20, 80,  37.50,  8),
 (10, 4, 1, 5, '18:35', 20, 70,  37.50,  5),
 (11, 5, 1, 5, '19:00', 20, 70,  31.25,  2),
 (12, 6, 3, 5, '18:45', 20, 80,  13.75,  0),
 -- Assorted off-peak / edge-of-peak sessions
 (13, 1, 1, 1, '08:15', 25, 85,  60.00,  3),
 (16, 5, 1, 1, '12:30', 20, 70,  50.00,  6),
 ( 5, 2, 2, 4, '21:50', 10, 80, 120.00,  2),   -- crosses 22:00: partly peak-priced
 ( 1, 4, 3, 6, '07:30', 10, 90,  60.00,  0),
 ( 9, 3, 1, 7, '14:00', 30, 90,  60.00,  8),
 (10, 1, 2, 3, '22:30', 40, 95,  60.00,  1),
 ( 3, 6, 3, 9, '18:05', 20,100,  22.00, 12);

INSERT INTO charging_session (port_id, vehicle_id, tariff_id, start_time, end_time, start_battery_pct, end_battery_pct,
                              energy_consumed_kwh, allocated_power_kw, total_cost, session_status)
SELECT t.port_id, t.vehicle_id, t.tariff_id, t.st, t.et, t.s_pct, t.e_pct, t.energy, t.alloc,
       fn_energy_cost(t.energy, t.st, t.et, tp.base_rate_per_kwh, tp.peak_multiplier)
     + fn_idle_cost(t.energy, t.st, t.et, t.alloc, tp.idle_fee_per_min),
       'Completed'
FROM (
    SELECT b.*, DATE_ADD(b.st, INTERVAL ROUND((b.energy / b.alloc * 60 + b.idle_min) * 60) SECOND) AS et
    FROM (
        SELECT r.*, ROUND((r.e_pct - r.s_pct) / 100 * v.battery_capacity_kwh, 2) AS energy,
               TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL r.day_off DAY), r.clock) AS st
        FROM tmp_hist r JOIN vehicle v ON v.vehicle_id = r.vehicle_id
    ) b
) t
JOIN tariff_plan tp ON tp.tariff_id = t.tariff_id;
DROP TEMPORARY TABLE tmp_hist;

-- 2 aborted sessions (no energy billed)
INSERT INTO charging_session (port_id, vehicle_id, tariff_id, start_time, end_time, start_battery_pct, end_battery_pct,
                              energy_consumed_kwh, allocated_power_kw, total_cost, session_status) VALUES
 ( 6, 4, 1, TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 5 DAY), '11:00:00'), TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 5 DAY), '11:04:00'), 40, NULL, 0, 60.00, 0, 'Aborted'),
 (15, 6, 3, TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 8 DAY), '17:20:00'), TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 8 DAY), '17:26:00'), 55, NULL, 0, 22.00, 0, 'Aborted');

-- 5 live sessions. Indiranagar is throttled: 132 kW requested vs 100 kW cap (x0.7576).
-- The triggers mark these ports 'Occupied'.
INSERT INTO charging_session (port_id, vehicle_id, tariff_id, start_time, start_battery_pct, allocated_power_kw, session_status) VALUES
 (13, 1, 1, NOW(6) - INTERVAL 28 MINUTE, 18,  45.45, 'Active'),
 (16, 5, 1, NOW(6) - INTERVAL 19 MINUTE, 24,  37.87, 'Active'),
 (14, 6, 3, NOW(6) - INTERVAL 41 MINUTE, 31,  16.66, 'Active'),
 ( 5, 2, 2, NOW(6) - INTERVAL 12 MINUTE, 22, 120.00, 'Active'),
 ( 6, 3, 1, NOW(6) - INTERVAL 33 MINUTE, 35,  60.00, 'Active');

UPDATE charger_port SET status = 'Faulted'     WHERE port_id IN (12, 15);
UPDATE charger_port SET status = 'Maintenance' WHERE port_id = 8;
