-- =====================================================================
-- Mandatory analytical queries (MySQL).  Run them one by one in MySQL Workbench.
-- The API loads these blocks by name, so what you read here is exactly what the endpoints execute.
-- =====================================================================
USE ev_network;

-- name: station_revenue
-- 1) Aggregate + join report: Station x Port x Session  ->  GET /api/reports/station-revenue
SELECT s.station_id,
       s.name                                         AS station_name,
       COUNT(DISTINCT p.port_id)                      AS ports,
       COUNT(cs.session_id)                           AS completed_sessions,
       COALESCE(SUM(cs.energy_consumed_kwh), 0)       AS total_energy_kwh,
       COALESCE(SUM(cs.total_cost), 0)                AS total_revenue,
       COALESCE(ROUND(AVG(cs.energy_consumed_kwh), 2), 0) AS avg_session_energy_kwh,
       COALESCE(ROUND(AVG(cs.total_cost), 2), 0)          AS avg_session_revenue
FROM charging_station s
LEFT JOIN charger_port p      ON p.station_id = s.station_id
LEFT JOIN charging_session cs ON cs.port_id = p.port_id AND cs.session_status = 'Completed'
GROUP BY s.station_id, s.name
ORDER BY total_revenue DESC;

-- name: peak_congestion
-- 2) Nested subquery report: stations above 80% port utilisation during 18:00-22:00
--    (last 30 days)  ->  GET /api/reports/peak-congestion
--    Innermost query: ports occupied at the instant each peak-hour session started.
--    Middle query:    the busiest such instant per station.
--    Outer query:     keep stations whose busiest peak instant exceeds 80% of their ports.
--    Note: sessions already running at 18:00 sharp are counted from the first peak-hour start onward.
SELECT s.station_id,
       s.name AS station_name,
       s.location_address,
       tp.total_ports,
       pk.peak_concurrent_ports,
       ROUND(100.0 * pk.peak_concurrent_ports / tp.total_ports, 1) AS peak_utilization_pct
FROM charging_station s
JOIN (SELECT station_id, COUNT(*) AS total_ports
        FROM charger_port
       GROUP BY station_id) tp ON tp.station_id = s.station_id
JOIN (
    SELECT x.station_id, MAX(x.concurrent_ports) AS peak_concurrent_ports
    FROM (
        SELECT p.station_id,
               (SELECT COUNT(DISTINCT b.port_id)
                  FROM charging_session b
                  JOIN charger_port bp ON bp.port_id = b.port_id
                 WHERE bp.station_id = p.station_id
                   AND b.session_status <> 'Aborted'
                   AND b.start_time <= a.start_time
                   AND COALESCE(b.end_time, NOW(6)) > a.start_time) AS concurrent_ports
          FROM charging_session a
          JOIN charger_port p ON p.port_id = a.port_id
         WHERE a.session_status <> 'Aborted'
           AND a.start_time >= NOW() - INTERVAL 30 DAY
           AND TIME(a.start_time) >= '18:00:00'
           AND TIME(a.start_time) <  '22:00:00'
    ) x
    GROUP BY x.station_id
) pk ON pk.station_id = s.station_id
WHERE pk.peak_concurrent_ports / tp.total_ports > 0.80
ORDER BY peak_utilization_pct DESC, s.name;

-- name: health_view_definition
-- 3) Database view (also created in schema.sql).
--    Session length in minutes = TIMESTAMPDIFF(MICROSECOND, start_time, end_time) / 60000000.
CREATE OR REPLACE VIEW station_health_revenue_view AS
SELECT s.station_id,
       s.name AS station_name,
       p.connector_type,
       COUNT(DISTINCT p.port_id) AS total_ports,
       COUNT(DISTINCT CASE WHEN p.status = 'Faulted' THEN p.port_id END) AS faulted_ports,
       ROUND(100.0 * COUNT(DISTINCT CASE WHEN p.status = 'Faulted' THEN p.port_id END)
             / COUNT(DISTINCT p.port_id), 2) AS fault_rate_pct,
       ROUND(AVG(CASE WHEN cs.session_status = 'Completed'
                      THEN TIMESTAMPDIFF(MICROSECOND, cs.start_time, cs.end_time) / 60000000 END), 2) AS avg_session_minutes,
       COALESCE(SUM(CASE WHEN cs.session_status = 'Completed' THEN cs.total_cost END), 0) AS total_revenue
FROM charging_station s
JOIN charger_port p ON p.station_id = s.station_id
LEFT JOIN charging_session cs ON cs.port_id = p.port_id
GROUP BY s.station_id, s.name, p.connector_type;

-- name: health_view
--    GET /api/reports/health-view
SELECT * FROM station_health_revenue_view ORDER BY station_name, connector_type;
