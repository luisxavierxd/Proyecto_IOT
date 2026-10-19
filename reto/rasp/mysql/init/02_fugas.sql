-- Fugas encontradas: dónde (distancia en la tubería), cómo (cámara, pico de TDS o marcada a mano) y su foto.
-- Corre en instalaciones nuevas; en las existentes el receptor la crea al conectarse (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS fugas (
    id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    ts          DATETIME(3)  NOT NULL,
    corrida     VARCHAR(32)  NOT NULL,
    origen      VARCHAR(8)   NOT NULL,      -- camara | tds | manual
    distancia_m FLOAT,
    confianza   FLOAT,                      -- 0..1 (detector); 1 para tds y manual
    tds_ppm     FLOAT,
    foto        VARCHAR(64),                -- archivo en rasp/video/fotos/ (servido en /video/fotos/)
    INDEX idx_corrida_ts (corrida, ts)
);
