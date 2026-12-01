-- =====================================================================
-- EV Charging Station Network & Dynamic Load Manager  |  MySQL 8.0.16+
-- 3NF schema, CHECK / UNIQUE / DEFAULT rules, triggers, functions, view.
-- Run the whole file in MySQL Workbench (File > Open SQL Script > lightning bolt).
-- Timestamps are local wall-clock (IST) DATETIME values.
-- =====================================================================
CREATE DATABASE IF NOT EXISTS ev_network CHARACTER SET utf8mb4;
USE ev_network;
SET time_zone = '+05:30';

SET FOREIGN_KEY_CHECKS = 0;
DROP VIEW  IF EXISTS station_health_revenue_view;
DROP TABLE IF EXISTS activity_log, charging_session, tariff_plan, vehicle, ev_user, charger_port, charging_station;
SET FOREIGN_KEY_CHECKS = 1;
DROP FUNCTION IF EXISTS peak_minutes;
DROP FUNCTION IF EXISTS fn_peak_fraction;
DROP FUNCTION IF EXISTS fn_energy_cost;
DROP FUNCTION IF EXISTS fn_idle_cost;

-- ---------------------------------------------------------------------
-- 1. Charging_Station
-- ---------------------------------------------------------------------
CREATE TABLE charging_station (
    station_id           INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name                 VARCHAR(120)  NOT NULL,
    location_address     TEXT          NOT NULL,
    latitude             DECIMAL(9,6)  NULL,
    longitude            DECIMAL(9,6)  NULL,
    max_grid_capacity_kw DECIMAL(8,2)  NOT NULL,
    is_active            BOOLEAN       NOT NULL DEFAULT TRUE,
    CONSTRAINT chk_station_lat CHECK (latitude  IS NULL OR latitude  BETWEEN -90  AND 90),
    CONSTRAINT chk_station_lon CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
    CONSTRAINT chk_station_cap CHECK (max_grid_capacity_kw > 0)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- 2. Charger_Port
-- ---------------------------------------------------------------------
CREATE TABLE charger_port (
    port_id        INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
    station_id     INT          NOT NULL,
    serial_number  VARCHAR(40)  NOT NULL,
    connector_type VARCHAR(10)  NOT NULL,
    max_power_kw   DECIMAL(7,2) NOT NULL,
    status         VARCHAR(12)  NOT NULL DEFAULT 'Available',
    CONSTRAINT uq_port_serial   UNIQUE (serial_number),
    CONSTRAINT fk_port_station  FOREIGN KEY (station_id) REFERENCES charging_station(station_id) ON DELETE CASCADE,
    CONSTRAINT chk_port_conn    CHECK (connector_type IN ('CCS2', 'Type-2', 'CHAdeMO')),
    CONSTRAINT chk_port_power   CHECK (max_power_kw > 0),
    CONSTRAINT chk_port_status  CHECK (status IN ('Available', 'Occupied', 'Faulted', 'Maintenance'))
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- 3. EV_User
-- ---------------------------------------------------------------------
CREATE TABLE ev_user (
    user_id        INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
    full_name      VARCHAR(120)  NOT NULL,
    email          VARCHAR(160)  NOT NULL,
    phone          VARCHAR(20)   NULL,
    wallet_balance DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    created_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_user_email    UNIQUE (email),
    CONSTRAINT chk_user_wallet  CHECK (wallet_balance >= 0)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- 4. Vehicle
-- ---------------------------------------------------------------------
CREATE TABLE vehicle (
    vehicle_id           INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id              INT          NOT NULL,
    license_plate        VARCHAR(20)  NOT NULL,
    make_model           VARCHAR(80)  NOT NULL,
    battery_capacity_kwh DECIMAL(6,2) NOT NULL,
    supported_connector  VARCHAR(10)  NOT NULL,
    CONSTRAINT uq_vehicle_plate  UNIQUE (license_plate),
    CONSTRAINT fk_vehicle_user   FOREIGN KEY (user_id) REFERENCES ev_user(user_id) ON DELETE CASCADE,
    CONSTRAINT chk_vehicle_batt  CHECK (battery_capacity_kwh > 0),
    CONSTRAINT chk_vehicle_conn  CHECK (supported_connector IN ('CCS2', 'Type-2', 'CHAdeMO'))
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- 5. Tariff_Plan
-- ---------------------------------------------------------------------
CREATE TABLE tariff_plan (
    tariff_id         INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
    plan_name         VARCHAR(60)  NOT NULL,
    base_rate_per_kwh DECIMAL(8,2) NOT NULL,
    peak_multiplier   DECIMAL(4,2) NOT NULL DEFAULT 1.50,      -- applied 18:00-22:00
    idle_fee_per_min  DECIMAL(6,2) NOT NULL DEFAULT 0.50,
    CONSTRAINT uq_tariff_name   UNIQUE (plan_name),
    CONSTRAINT chk_tariff_base  CHECK (base_rate_per_kwh > 0),
    CONSTRAINT chk_tariff_peak  CHECK (peak_multiplier >= 1),
    CONSTRAINT chk_tariff_idle  CHECK (idle_fee_per_min >= 0)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------
-- 6. Charging_Session
-- active_port_key / active_vehicle_key are NULL unless the session is Active; their UNIQUE keys
-- give "one active session per port / per vehicle" (MySQL has no partial unique indexes).
-- ---------------------------------------------------------------------
CREATE TABLE charging_session (
    session_id          INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
    port_id             INT           NOT NULL,
    vehicle_id          INT           NOT NULL,
    tariff_id           INT           NOT NULL,
    start_time          DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    end_time            DATETIME(6)   NULL,
    start_battery_pct   INT           NOT NULL,
    end_battery_pct     INT           NULL,
    energy_consumed_kwh DECIMAL(8,2)  NOT NULL DEFAULT 0.00,
    allocated_power_kw  DECIMAL(7,2)  NULL,
    total_cost          DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    session_status      VARCHAR(10)   NOT NULL DEFAULT 'Active',
    active_port_key     INT GENERATED ALWAYS AS (CASE WHEN session_status = 'Active' THEN port_id    ELSE NULL END) STORED,
    active_vehicle_key  INT GENERATED ALWAYS AS (CASE WHEN session_status = 'Active' THEN vehicle_id ELSE NULL END) STORED,
    CONSTRAINT fk_session_port     FOREIGN KEY (port_id)    REFERENCES charger_port(port_id),
    CONSTRAINT fk_session_vehicle  FOREIGN KEY (vehicle_id) REFERENCES vehicle(vehicle_id),
    CONSTRAINT fk_session_tariff   FOREIGN KEY (tariff_id)  REFERENCES tariff_plan(tariff_id),
    CONSTRAINT uq_active_session_port    UNIQUE (active_port_key),
    CONSTRAINT uq_active_session_vehicle UNIQUE (active_vehicle_key),
    CONSTRAINT chk_session_status  CHECK (session_status IN ('Active', 'Completed', 'Aborted')),
    CONSTRAINT chk_energy          CHECK (energy_consumed_kwh >= 0),
    CONSTRAINT chk_alloc           CHECK (allocated_power_kw IS NULL OR allocated_power_kw >= 0),
    CONSTRAINT chk_cost            CHECK (total_cost >= 0),
    CONSTRAINT chk_start_battery   CHECK (start_battery_pct >= 0 AND start_battery_pct < 100),
    CONSTRAINT chk_end_battery     CHECK (end_battery_pct IS NULL
                                          OR (end_battery_pct > start_battery_pct AND end_battery_pct <= 100)),
    CONSTRAINT chk_end_after_start CHECK (end_time IS NULL OR end_time > start_time),
    CONSTRAINT chk_active_is_open  CHECK (session_status <> 'Active' OR end_time IS NULL),
    CONSTRAINT chk_completed_full  CHECK (session_status <> 'Completed'
                                          OR (end_time IS NOT NULL AND end_battery_pct IS NOT NULL))
) ENGINE = InnoDB;
CREATE INDEX idx_session_port_start ON charging_session (port_id, start_time);

-- ---------------------------------------------------------------------
-- Activity log (written by the API in the same transaction as each change)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS activity_log (
    log_id     INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
    created_at DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    action     VARCHAR(20)  NOT NULL,
    entity     VARCHAR(30)  NOT NULL,
    entity_id  INT          NULL,
    summary    TEXT         NOT NULL,
    details    JSON         NULL
) ENGINE = InnoDB;

-- =====================================================================
-- Tariff engine (stored functions shared by the API and the seed data)
-- =====================================================================
DELIMITER $$

-- Minutes of [p_start, p_end] that fall inside the daily 18:00-22:00 peak window.
CREATE FUNCTION peak_minutes(p_start DATETIME(6), p_end DATETIME(6)) RETURNS DECIMAL(14,4)
DETERMINISTIC
BEGIN
    DECLARE d DATETIME(6) DEFAULT TIMESTAMP(DATE(p_start));
    DECLARE a DATETIME(6);
    DECLARE b DATETIME(6);
    DECLARE total DECIMAL(14,4) DEFAULT 0;
    WHILE d < p_end DO
        SET a = GREATEST(p_start, d + INTERVAL 18 HOUR);
        SET b = LEAST(p_end,   d + INTERVAL 22 HOUR);
        IF b > a THEN
            SET total = total + TIMESTAMPDIFF(MICROSECOND, a, b) / 60000000;
        END IF;
        SET d = d + INTERVAL 1 DAY;
    END WHILE;
    RETURN total;
END$$

-- Share (0..1) of the session that happened in peak hours.
CREATE FUNCTION fn_peak_fraction(p_start DATETIME(6), p_end DATETIME(6)) RETURNS DECIMAL(6,4)
DETERMINISTIC
BEGIN
    DECLARE total_min DECIMAL(14,4);
    SET total_min = GREATEST(TIMESTAMPDIFF(MICROSECOND, p_start, p_end) / 60000000, 0);
    IF total_min > 0 THEN
        RETURN LEAST(peak_minutes(p_start, p_end) / total_min, 1);
    ELSEIF TIME(p_start) >= '18:00:00' AND TIME(p_start) < '22:00:00' THEN
        RETURN 1;
    END IF;
    RETURN 0;
END$$

-- Energy charge = kWh * base_rate * (1 + peak_share * (peak_multiplier - 1))
CREATE FUNCTION fn_energy_cost(p_energy DECIMAL(10,2), p_start DATETIME(6), p_end DATETIME(6),
                               p_base DECIMAL(8,2), p_mult DECIMAL(4,2)) RETURNS DECIMAL(12,2)
DETERMINISTIC
BEGIN
    RETURN ROUND(p_energy * p_base * (1 + fn_peak_fraction(p_start, p_end) * (p_mult - 1)), 2);
END$$

-- Idle fee for minutes beyond the time needed to deliver the energy at the allocated power.
CREATE FUNCTION fn_idle_cost(p_energy DECIMAL(10,2), p_start DATETIME(6), p_end DATETIME(6),
                             p_alloc DECIMAL(7,2), p_idle_fee DECIMAL(6,2)) RETURNS DECIMAL(12,2)
DETERMINISTIC
BEGIN
    DECLARE total_min  DECIMAL(14,4);
    DECLARE charge_min DECIMAL(14,4);
    SET total_min  = GREATEST(TIMESTAMPDIFF(MICROSECOND, p_start, p_end) / 60000000, 0);
    SET charge_min = IF(COALESCE(p_alloc, 0) > 0, p_energy / p_alloc * 60, 0);
    RETURN ROUND(GREATEST(0, total_min - charge_min) * p_idle_fee, 2);
END$$

-- =====================================================================
-- Triggers: validation, grid-cap guard, port-state synchronisation
-- =====================================================================
CREATE TRIGGER trg_session_before_insert BEFORE INSERT ON charging_session
FOR EACH ROW
BEGIN
    DECLARE v_missing INT DEFAULT 0;
    DECLARE v_pstatus VARCHAR(12);
    DECLARE v_pconn   VARCHAR(10);
    DECLARE v_pmax    DECIMAL(7,2);
    DECLARE v_station INT;
    DECLARE v_active  TINYINT(1);
    DECLARE v_cap     DECIMAL(8,2);
    DECLARE v_vconn   VARCHAR(10);
    DECLARE v_others  DECIMAL(12,2);
    DECLARE v_msg     VARCHAR(255);
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_missing = 1;

    SELECT p.status, p.connector_type, p.max_power_kw, p.station_id, s.is_active, s.max_grid_capacity_kw
      INTO v_pstatus, v_pconn, v_pmax, v_station, v_active, v_cap
      FROM charger_port p JOIN charging_station s ON s.station_id = p.station_id
     WHERE p.port_id = NEW.port_id;
    IF v_missing = 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Port does not exist';
    END IF;

    SELECT supported_connector INTO v_vconn FROM vehicle WHERE vehicle_id = NEW.vehicle_id;
    IF v_missing = 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Vehicle does not exist';
    END IF;

    IF v_vconn <> v_pconn THEN
        SET v_msg = CONCAT('Connector mismatch: vehicle uses ', v_vconn, ', port offers ', v_pconn);
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
    END IF;

    IF NEW.session_status = 'Active' THEN
        IF v_active = 0 THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Station is inactive';
        END IF;
        IF v_pstatus <> 'Available' THEN
            SET v_msg = CONCAT('Port is not available (current status: ', v_pstatus, ')');
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
        END IF;
        IF NEW.allocated_power_kw IS NULL THEN
            SET NEW.allocated_power_kw = v_pmax;
        END IF;
        SELECT COALESCE(SUM(cs.allocated_power_kw), 0) INTO v_others
          FROM charging_session cs JOIN charger_port p ON p.port_id = cs.port_id
         WHERE p.station_id = v_station AND cs.session_status = 'Active';
        IF v_others + NEW.allocated_power_kw > v_cap + 0.001 THEN
            SET v_msg = CONCAT('Grid capacity breached: ', v_others + NEW.allocated_power_kw,
                                          ' kW allocated vs ', v_cap, ' kW cap');
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
        END IF;
    END IF;
END$$

CREATE TRIGGER trg_session_before_update BEFORE UPDATE ON charging_session
FOR EACH ROW
BEGIN
    DECLARE v_station INT;
    DECLARE v_cap     DECIMAL(8,2);
    DECLARE v_others  DECIMAL(12,2);
    DECLARE v_msg     VARCHAR(255);

    IF OLD.session_status <> 'Active' THEN          -- closed sessions are immutable
        SET v_msg = CONCAT('Session ', OLD.session_id, ' is already ', OLD.session_status,
                                      ', it cannot be modified');
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
    END IF;

    IF NEW.session_status = 'Active' AND NOT (NEW.allocated_power_kw <=> OLD.allocated_power_kw) THEN
        SELECT p.station_id, s.max_grid_capacity_kw INTO v_station, v_cap
          FROM charger_port p JOIN charging_station s ON s.station_id = p.station_id
         WHERE p.port_id = NEW.port_id;
        SELECT COALESCE(SUM(cs.allocated_power_kw), 0) INTO v_others
          FROM charging_session cs JOIN charger_port p ON p.port_id = cs.port_id
         WHERE p.station_id = v_station AND cs.session_status = 'Active' AND cs.session_id <> NEW.session_id;
        IF v_others + COALESCE(NEW.allocated_power_kw, 0) > v_cap + 0.001 THEN
            SET v_msg = CONCAT('Grid capacity breached: ', v_others + COALESCE(NEW.allocated_power_kw, 0),
                                          ' kW allocated vs ', v_cap, ' kW cap');
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
        END IF;
    END IF;
END$$

-- State synchronisation: Active -> port Occupied; Completed/Aborted -> port Available
CREATE TRIGGER trg_session_after_insert AFTER INSERT ON charging_session
FOR EACH ROW
BEGIN
    IF NEW.session_status = 'Active' THEN
        UPDATE charger_port SET status = 'Occupied' WHERE port_id = NEW.port_id;
    END IF;
END$$

CREATE TRIGGER trg_session_after_update AFTER UPDATE ON charging_session
FOR EACH ROW
BEGIN
    IF OLD.session_status = 'Active' AND NEW.session_status <> 'Active' THEN
        UPDATE charger_port SET status = 'Available' WHERE port_id = NEW.port_id AND status = 'Occupied';
    END IF;
END$$

DELIMITER ;

-- =====================================================================
-- Station_Health_Revenue_View (grouped by station and connector type)
-- =====================================================================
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
