"""Escritores a InfluxDB y a MySQL con la misma idea que el InfluxWriter de TelemetryStack:
si la base no responde, los datos se guardan en memoria (hasta 1000) y se reintenta cada 5 s,
así el receptor nunca se detiene ni pierde lo de una caída corta.
"""

from __future__ import annotations

import logging
import time
from collections import deque
from datetime import datetime

log = logging.getLogger("receptor")

REINTENTO_S = 5.0
MAX_PENDIENTES = 1000


# ─── InfluxDB ───
class EscritorInflux:
    def __init__(self, url: str, token: str, org: str, bucket: str) -> None:
        from influxdb_client import InfluxDBClient
        from influxdb_client.client.write_api import SYNCHRONOUS

        self.client = InfluxDBClient(url=url, token=token, org=org, timeout=5000)
        self.api = self.client.write_api(write_options=SYNCHRONOUS)
        self.org, self.bucket = org, bucket
        self.pendientes: deque = deque(maxlen=MAX_PENDIENTES)
        self.siguiente_intento = 0.0
        self.caida = False

    def escribir(self, medicion: str, campos: dict, tags: dict, ts: datetime) -> None:
        from influxdb_client import Point, WritePrecision

        p = Point(medicion).time(ts, WritePrecision.MS)
        for k, v in tags.items():
            p.tag(k, v)
        for k, v in campos.items():
            if v is not None:
                p.field(k, v)
        self.pendientes.append(p)
        self.vaciar()

    def vaciar(self) -> None:
        if not self.pendientes or time.monotonic() < self.siguiente_intento:
            return
        try:
            self.api.write(bucket=self.bucket, org=self.org, record=list(self.pendientes))
            if self.caida:
                log.info("influx: de vuelta, escritos %d pendientes", len(self.pendientes))
            self.pendientes.clear()
            self.caida = False
        except Exception as exc:  # urllib3 / ApiException: cualquier falla de red o de la base
            if not self.caida:
                log.warning("influx: no responde (%s); guardando en memoria", exc)
            self.caida = True
            self.siguiente_intento = time.monotonic() + REINTENTO_S


# ─── MySQL ───
class EscritorMySQL:
    def __init__(self, host: str, port: int, usuario: str, clave: str, base: str, al_conectar: list[str] = ()) -> None:
        import pymysql

        self.pymysql = pymysql
        self.cfg = dict(host=host, port=port, user=usuario, password=clave, database=base,
                        autocommit=True, connect_timeout=5)
        self.al_conectar = list(al_conectar)  # SQL que corre en cada conexión (p. ej. CREATE TABLE IF NOT EXISTS)
        self.con = None
        self.pendientes: deque = deque(maxlen=MAX_PENDIENTES)
        self.siguiente_intento = 0.0
        self.caida = False

    def escribir(self, tabla: str, fila: dict) -> None:
        # tabla y columnas vienen del código del receptor, no de la S3; los valores van como parámetros
        columnas = ", ".join(fila)
        marcas = ", ".join(["%s"] * len(fila))
        self.pendientes.append((f"INSERT INTO {tabla} ({columnas}) VALUES ({marcas})", tuple(fila.values())))
        self.vaciar()

    def vaciar(self) -> None:
        if not self.pendientes or time.monotonic() < self.siguiente_intento:
            return
        try:
            if self.con is None:
                self.con = self.pymysql.connect(**self.cfg)
                with self.con.cursor() as cur:
                    for sql in self.al_conectar:
                        cur.execute(sql)
            with self.con.cursor() as cur:
                while self.pendientes:
                    sql, valores = self.pendientes[0]
                    cur.execute(sql, valores)
                    self.pendientes.popleft()
            if self.caida:
                log.info("mysql: de vuelta")
            self.caida = False
        except self.pymysql.Error as exc:
            if not self.caida:
                log.warning("mysql: no responde (%s); guardando en memoria", exc)
            self.caida = True
            if self.con is not None:
                try:
                    self.con.close()
                except self.pymysql.Error:
                    pass
            self.con = None
            self.siguiente_intento = time.monotonic() + REINTENTO_S
