-- Esquema de Ductobot en MySQL. Corre solo la primera vez que arranca el contenedor (volumen vacío).
-- Para volver a crearlo: docker compose down, borrar el volumen ductobot_mysql-data, docker compose up -d.
-- Todas las horas (ts) están en UTC.

USE ductobot;

-- Telemetría de la boya, como la manda la S3 (cada 500 ms)
CREATE TABLE telemetria (
    id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    ts           DATETIME(3)  NOT NULL,          -- hora de llegada a la Pi
    corrida      VARCHAR(32)  NOT NULL,          -- una por cada arranque del receptor (ver --corrida)
    seq          INT UNSIGNED,                   -- número de paquete de la boya
    boya_ok      TINYINT(1)   NOT NULL,
    distancia_m  FLOAT,
    velocidad_ms FLOAT,
    rumbo_deg    FLOAT,
    tds_ppm      FLOAT,
    alarma       TINYINT(1)   NOT NULL DEFAULT 0,
    rssi_dbm     SMALLINT,
    perdidas_pct FLOAT,
    INDEX idx_ts (ts),
    INDEX idx_corrida_ts (corrida, ts)
);

-- Estado de la Pi (cada 1 s, lo mismo que se le manda a la S3)
CREATE TABLE estado_pi (
    id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    ts             DATETIME(3) NOT NULL,
    corrida        VARCHAR(32) NOT NULL,
    temp_cpu       FLOAT,
    internet       TINYINT(1),
    tailscale      TINYINT(1),
    gopro          TINYINT(1),
    coral          TINYINT(1),
    fps_inferencia FLOAT,
    detecciones    INT,
    INDEX idx_ts (ts)
);

-- Botones presionados en la pantalla de la S3
CREATE TABLE eventos (
    id      BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    ts      DATETIME(3) NOT NULL,
    corrida VARCHAR(32) NOT NULL,
    boton   VARCHAR(16) NOT NULL,
    activo  TINYINT(1),
    INDEX idx_ts (ts)
);

-- Resumen de cada corrida
CREATE VIEW resumen_corridas AS
SELECT corrida,
       MIN(ts)                      AS inicio,
       MAX(ts)                      AS fin,
       ROUND(MAX(distancia_m), 2)   AS distancia_m,
       ROUND(AVG(tds_ppm))          AS tds_promedio,
       ROUND(MAX(tds_ppm))          AS tds_max,
       SUM(alarma)                  AS muestras_en_alarma,
       COUNT(*)                     AS muestras
FROM telemetria
GROUP BY corrida;

-- Perfil de TDS por metro de tubería (promedio de cada tramo de 1 m)
CREATE VIEW tds_por_metro AS
SELECT corrida,
       FLOOR(distancia_m)      AS metro,
       ROUND(AVG(tds_ppm))     AS tds_promedio,
       ROUND(MAX(tds_ppm))     AS tds_max
FROM telemetria
WHERE boya_ok = 1
GROUP BY corrida, FLOOR(distancia_m);
