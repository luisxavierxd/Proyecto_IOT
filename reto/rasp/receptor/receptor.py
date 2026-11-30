#!/usr/bin/env python3
"""Receptor de Ductobot: lee la telemetría de la S3 por el CH343 y la guarda en InfluxDB y MySQL.
También le manda a la S3, cada segundo, el estado de la Pi (sirve de heartbeat para su pantalla).

Protocolo (ver esp32-s3/src/enlace_pi.cpp): una línea de JSON por mensaje.
  S3 -> Pi  {"t":"tel", ...}  telemetría de la boya, cada 500 ms
            {"t":"cmd", ...}  botón presionado en la pantalla: captura (Marcar fuga), deteccion (on/off del
                              detector de la cámara) o corrida (nueva corrida; la S3 ya puso en 0 la distancia de la boya)
            {"t":"vid","on":1}  la pantalla Video está abierta: mandar video (se repite cada 1 s)
            {"t":"vid","ok":N}  ya dibujó el cuadro N: se puede mandar el siguiente
  Pi -> S3  {"t":"pi", ...}   estado de la Pi, cada 1 s
            0x01 "V" <largo uint32 little endian> <JPEG>   un cuadro de video (binario, entre líneas)
Las líneas que no son JSON son mensajes de diagnóstico de la S3: solo se muestran en el log.

Uso:
  python receptor.py                 # busca solo el CH343
  python receptor.py --puerto /dev/ttyACM0
  python receptor.py --simular       # sin S3: inventa telemetría para probar las bases y Grafana
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import os
import random
import struct
import sys
import threading
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from escritores import EscritorInflux, EscritorMySQL
from estado_pi import EstadoPi
from reconexion import ReconnectingPort

log = logging.getLogger("receptor")

PERIODO_ESTADO_PI_S = 1.0
VID_CH343 = 0x1A86
VIDEO_URL = "http://127.0.0.1:8090"
# Video a la pantalla de la S3: sin confirmación de la S3 en este tiempo se manda el siguiente cuadro igual
ESPERA_CONFIRMACION_S = 1.0
FPS_TABLETA = 12
VIDEO_PEDIDO_S = 3.0  # sin {"t":"vid","on":1} en este tiempo, la S3 salió de la pantalla Video
# Fugas por TDS: se registra una al pasar de 900 ppm; la siguiente, hasta que baje de 850 y vuelva a subir
TDS_FUGA = 900
TDS_SALIDA = 850
# La cámara ve la misma fuga varias veces: dentro de este tramo se cuenta como la misma
MISMA_FUGA_M = 0.3
MISMA_FUGA_FILTRO_M = float(os.environ.get("MISMA_FUGA_FILTRO_M", "0.08"))  # demo: los hoyos están cerca
SQL_FUGAS = Path(__file__).resolve().parent.parent / "mysql" / "init" / "02_fugas.sql"


# ─── Configuración (.env, igual que TelemetryStack) ───
def cargar_env(ruta: Path) -> None:
    if not ruta.exists():
        return
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        linea = linea.strip()
        if linea and not linea.startswith("#") and "=" in linea:
            k, v = linea.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())


def argumentos() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Receptor serial de Ductobot (S3 -> InfluxDB + MySQL)")
    p.add_argument("--puerto", default=os.environ.get("PUERTO") or None, help="vacío = buscar el CH343")
    p.add_argument("--baudios", type=int, default=int(os.environ.get("BAUDIOS", "2000000")))
    p.add_argument("--corrida", default=nombre_corrida(),
                   help="nombre de esta corrida (por defecto, fecha y hora de arranque)")
    p.add_argument("--simular", action="store_true", help="no usar la S3; generar datos falsos")
    p.add_argument("--sin-influx", action="store_true")
    p.add_argument("--sin-mysql", action="store_true")
    return p.parse_args()


# ─── Puerto serie ───
def buscar_ch343() -> str:
    from serial.tools import list_ports

    for p in list_ports.comports():
        if p.vid == VID_CH343:
            return p.device
    raise OSError("no encuentro el CH343 (USB 1a86:xxxx); ¿está conectada la S3?")


def abridor(puerto: str | None, baudios: int):
    import serial

    def abrir():
        s = serial.Serial()
        s.port = puerto or buscar_ch343()
        s.baudrate = baudios
        s.timeout = 0
        # Sin esto, el auto-reset del CH343 (DTR/RTS) reinicia la S3 o la deja en modo descarga
        s.dtr = False
        s.rts = False
        s.open()
        return s

    return abrir


class FuenteSimulada:
    """Se comporta como el puerto, pero inventa lo que mandaría la S3 (mismo JSON)."""

    is_open = True

    def __init__(self) -> None:
        self.t0 = time.monotonic()
        self.ultimo = 0.0
        self.seq = 0
        self.dist = 0.0

    def read(self) -> bytes:
        ahora = time.monotonic()
        if ahora - self.ultimo < 0.5:
            return b""
        self.ultimo = ahora
        t = (ahora - self.t0) % 60
        if t < 0.6:
            self.dist = 0.0
        vel = 0.3 + 0.08 * math.sin(ahora / 2.5)
        self.dist += vel * 0.5
        tds = 250 + 40 * math.sin(self.dist * 0.8) + random.uniform(-15, 15)
        if 6 < self.dist < 9:
            tds += 750 * math.sin((self.dist - 6) / 3 * math.pi)
        self.seq += 1
        msg = {"t": "tel", "seq": self.seq, "boya": 1, "dist": round(self.dist, 2), "vel": round(vel, 2),
               "rumbo": round((90 + 35 * math.sin(ahora / 7)) % 360, 1), "tds": round(tds),
               "alarma": int(tds > 900), "rssi": random.randint(-70, -55), "perd": 0.3}
        return (json.dumps(msg) + "\n").encode()

    def write(self, data: bytes) -> bool:
        return True

    def close(self) -> None:
        pass


def nombre_corrida() -> str:
    return datetime.now().strftime("%Y%m%d-%H%M%S")


def detector_activo(activo: bool) -> bool:
    """Prende o apaga el detector de fugas del servicio de video (botón Detección de la tablet)."""
    try:
        req = urllib.request.Request(f"{VIDEO_URL}/deteccion?on={int(activo)}", method="POST")
        with urllib.request.urlopen(req, timeout=1):
            return True
    except OSError:
        return False


def pedir_foto(origen: str) -> str:
    """Le pide al servicio de video que guarde el cuadro actual; "" si no hay video."""
    try:
        req = urllib.request.Request(f"{VIDEO_URL}/captura?origen={origen}&interno=1", method="POST")
        with urllib.request.urlopen(req, timeout=1) as r:
            return json.loads(r.read()).get("foto", "")
    except (OSError, ValueError):
        return ""


# ─── Receptor ───
class EmisorVideo:
    """Manda cuadros del servicio de video a la S3 mientras tenga abierta la pantalla Video.
    Espera la confirmación de cada cuadro antes del siguiente: así nunca se llena el búfer de la S3."""

    def __init__(self, escribir) -> None:
        self.escribir = escribir
        self.pedido_hasta = 0.0
        self.confirmado = threading.Event()
        self.enviados = 0
        threading.Thread(target=self._correr, daemon=True).start()

    def mensaje(self, m: dict) -> None:
        if m.get("on"):
            if time.monotonic() > self.pedido_hasta:
                log.info("la S3 abrió la pantalla Video: mandando video")
            self.pedido_hasta = time.monotonic() + VIDEO_PEDIDO_S
        if "ok" in m:
            self.confirmado.set()

    def _correr(self) -> None:
        cuadro = -1
        while True:
            if time.monotonic() > self.pedido_hasta:
                time.sleep(0.2)
                continue
            t0 = time.monotonic()
            try:
                with urllib.request.urlopen(f"{VIDEO_URL}/tableta.jpg?n={cuadro}", timeout=3) as r:
                    cuadro = int(r.headers.get("X-Cuadro", cuadro))
                    jpeg = r.read()
            except OSError:
                time.sleep(1)  # sin video (GoPro apagada o servicio caído)
                continue
            self.confirmado.clear()
            if not self.escribir(b"\x01V" + struct.pack("<I", len(jpeg)) + jpeg):
                time.sleep(1)
                continue
            self.enviados += 1
            self.confirmado.wait(ESPERA_CONFIRMACION_S)
            time.sleep(max(0.0, 1 / FPS_TABLETA - (time.monotonic() - t0)))


class Receptor:
    def __init__(self, corrida: str, influx: EscritorInflux | None, mysql: EscritorMySQL | None) -> None:
        self.video: EmisorVideo | None = None
        self.influx = influx
        self.mysql = mysql
        self.mensajes = 0
        self.errores = 0
        self.nueva_corrida(corrida)

    def nueva_corrida(self, corrida: str) -> None:
        """Una corrida = un recorrido del tubo. Empieza al arrancar el receptor o con el botón Nueva corrida."""
        self.corrida = corrida
        self.tags = {"corrida": corrida, "equipo": "ductobot"}
        # Fugas
        self.distancia: float | None = None
        self.boya_ok = False   # la boya está mandando datos (si no, la distancia se queda fija y no sirve)
        self.tds: float | None = None
        self.en_zona_tds = False
        self.fugas = 0
        self.ultima_fuga_m: float | None = None
        self.ultima_por_origen: dict[str, float] = {}
        self.evento_video: int | None = None  # id del último evento de video ya registrado
        self.inicio_ms = int(time.time() * 1000)  # los ids de evento son la hora en ms

    def linea(self, texto: str) -> None:
        if not texto.startswith("{"):
            log.info("[s3] %s", texto)
            return
        try:
            msg = json.loads(texto)
        except json.JSONDecodeError:
            self.errores += 1
            log.debug("linea cortada: %r", texto)
            return
        self.mensajes += 1
        ahora = datetime.now(timezone.utc)
        tipo = msg.get("t")
        if tipo == "tel":
            self.telemetria(msg, ahora)
        elif tipo == "cmd":
            self.evento(msg, ahora)
        elif tipo == "vid" and self.video:
            self.video.mensaje(msg)

    def telemetria(self, m: dict, ts: datetime) -> None:
        def num(k):  # float o None si no vino
            v = m.get(k)
            return float(v) if isinstance(v, (int, float)) else None

        fila = {
            "seq": m.get("seq"),
            "boya_ok": int(bool(m.get("boya"))),
            "distancia_m": num("dist"),
            "velocidad_ms": num("vel"),
            "rumbo_deg": num("rumbo"),
            "tds_ppm": num("tds"),
            "alarma": int(bool(m.get("alarma"))),
            "rssi_dbm": num("rssi"),
            "perdidas_pct": num("perd"),
        }
        if self.influx:
            # simulado: bits SIM_* de paquete_boya.h (1 = movimiento, 2 = TDS); solo va a Influx, la tabla de MySQL no lo tiene
            self.influx.escribir("telemetria", {**fila, "simulado": int(m.get("sim") or 0)}, self.tags, ts)
        if self.mysql:
            self.mysql.escribir("telemetria", {"ts": ts.replace(tzinfo=None), "corrida": self.corrida, **fila})

        if fila["distancia_m"] is not None:
            self.distancia = fila["distancia_m"]
        self.boya_ok = bool(fila["boya_ok"])
        self.tds = fila["tds_ppm"]
        if fila["boya_ok"] and self.tds is not None:
            if not self.en_zona_tds and self.tds > TDS_FUGA:
                self.en_zona_tds = True
                self.registrar_fuga("tds", 1.0)
            elif self.en_zona_tds and self.tds < TDS_SALIDA:
                self.en_zona_tds = False

    # ─── Fugas ───
    def revisar_video(self, video: dict) -> None:
        """Si el servicio de video anunció un evento nuevo (detección o botón de la web), se registra."""
        ev = video.get("evento")
        if not ev:
            return
        if ev["id"] < self.inicio_ms:
            return  # evento de antes de arrancar el receptor: no es de esta corrida
        if ev["id"] != self.evento_video:
            self.evento_video = ev["id"]
            # con el filtro de hoyos (demo) los hoyos están a pocos cm uno del otro: se juntan solo si están a menos
            # de MISMA_FUGA_FILTRO_M (con el modelo, de campo, MISMA_FUGA_M)
            radio = MISMA_FUGA_FILTRO_M if video.get("detector") == "filtro" else MISMA_FUGA_M
            self.registrar_fuga(ev.get("origen", "camara"), float(ev.get("score", 0)), ev.get("foto", ""), radio)

    def registrar_fuga(self, origen: str, confianza: float, foto: str | None = None,
                       radio: float = MISMA_FUGA_M) -> None:
        d = self.distancia
        anterior = self.ultima_por_origen.get(origen)
        # solo con la boya prendida: apagada, la distancia no cambia y todas las fugas caerían "en el mismo lugar"
        if origen == "camara" and self.boya_ok and d is not None and anterior is not None and abs(d - anterior) < radio:
            log.info("fuga por cámara a %.2f m: misma que la anterior (a menos de %.2f m), no se registra", d, radio)
            return
        if foto is None:
            foto = pedir_foto(origen)
        ts = datetime.now(timezone.utc)
        self.fugas += 1
        self.ultima_fuga_m = d
        if d is not None:
            self.ultima_por_origen[origen] = d
        log.warning("FUGA #%d (%s) a %s m, TDS %s, foto %s", self.fugas, origen,
                    "?" if d is None else f"{d:.2f}", self.tds, foto or "-")
        campos = {"distancia_m": d, "confianza": confianza, "tds_ppm": self.tds, "foto": foto or ""}
        if self.influx:
            self.influx.escribir("fugas", campos, {**self.tags, "origen": origen}, ts)
        if self.mysql:
            self.mysql.escribir("fugas", {"ts": ts.replace(tzinfo=None), "corrida": self.corrida, "origen": origen, **campos})

    def evento(self, m: dict, ts: datetime) -> None:
        boton = str(m.get("boton", ""))[:16]
        activo = int(bool(m.get("activo")))
        log.info("boton: %s (activo=%d)", boton, activo)
        if boton == "captura":  # botón "Marcar fuga" de la tablet
            self.registrar_fuga("manual", 1.0)
        elif boton == "deteccion":
            if not detector_activo(bool(activo)):
                log.warning("no se pudo %s el detector (¿servicio de video caído?)", "prender" if activo else "apagar")
        if self.influx:
            self.influx.escribir("eventos", {"activo": activo}, {**self.tags, "boton": boton}, ts)
        if self.mysql:
            self.mysql.escribir("eventos", {"ts": ts.replace(tzinfo=None), "corrida": self.corrida,
                                            "boton": boton, "activo": activo})
        if boton == "corrida":  # el evento queda en la corrida que se cierra; lo que sigue ya es de la nueva
            anterior = self.corrida
            self.nueva_corrida(nombre_corrida())
            log.info("corrida %s terminada; empieza %s", anterior, self.corrida)

    def estado_pi(self, e: dict) -> None:
        ts = datetime.now(timezone.utc)
        fila = {"temp_cpu": float(e["temp"]), "internet": int(e["inet"]), "tailscale": int(e["tailscale"]),
                "gopro": int(e["gopro"]), "coral": int(e["coral"]), "fps_inferencia": float(e["fps"]),
                "detecciones": int(e["det"])}
        if self.influx:
            self.influx.escribir("estado_pi", fila, self.tags, ts)
        if self.mysql:
            self.mysql.escribir("estado_pi", {"ts": ts.replace(tzinfo=None), "corrida": self.corrida, **fila})

    def reintentar_bases(self) -> None:
        if self.influx:
            self.influx.vaciar()
        if self.mysql:
            self.mysql.vaciar()


def main() -> None:
    cargar_env(Path(__file__).resolve().parent.parent / ".env")
    args = argumentos()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")

    try:
        influx = None
        if os.environ.get("USAR_INFLUX", "1") == "1" and not args.sin_influx:
            influx = EscritorInflux(os.environ.get("INFLUX_URL", "http://localhost:8087"), os.environ["INFLUX_TOKEN"],
                                    os.environ["INFLUX_ORG"], os.environ.get("INFLUX_BUCKET", "ductobot"))
        mysql = None
        if os.environ.get("USAR_MYSQL", "1") == "1" and not args.sin_mysql:
            mysql = EscritorMySQL(os.environ.get("MYSQL_HOST", "localhost"), int(os.environ.get("MYSQL_PORT", "3306")),
                                  os.environ["MYSQL_USER"], os.environ["MYSQL_PASSWORD"], "ductobot",
                                  al_conectar=[SQL_FUGAS.read_text(encoding="utf-8")])  # crea la tabla fugas si falta
    except ImportError as exc:
        sys.exit(f"Falta una librería ({exc.name}). Instalar: pip install -r requirements.txt")
    except KeyError as exc:
        sys.exit(f"Falta {exc} en ../.env (copiar .env.example)")

    receptor = Receptor(args.corrida, influx, mysql)
    log.info("corrida %s | influx=%s mysql=%s", args.corrida, "si" if influx else "no", "si" if mysql else "no")

    if args.simular:
        puerto = FuenteSimulada()
        log.info("modo simulado (sin S3)")
    else:
        puerto = ReconnectingPort(
            abridor(args.puerto, args.baudios),
            backoff_min_s=0.5,
            backoff_max_s=5.0,
            on_open=lambda re: log.info("S3 %s en %s", "reconectada" if re else "conectada", puerto.port.port),
            on_lost=lambda exc: log.warning("S3 desconectada (%s)", exc),
        )

    # Dos hilos escriben al puerto (estado de la Pi y video): el candado evita que se mezclen los bytes
    candado = threading.Lock()

    def escribir(datos: bytes) -> bool:
        with candado:
            return puerto.is_open and puerto.write(datos)

    if not args.simular:
        receptor.video = EmisorVideo(escribir)

    estado = EstadoPi()
    bufer = b""
    ultimo_estado = 0.0
    ultimo_aviso = 0.0
    try:
        while True:
            datos = puerto.read()
            if datos:
                bufer += datos
                *lineas, bufer = bufer.split(b"\n")
                for l in lineas:
                    texto = l.decode("utf-8", errors="replace").strip()
                    if texto:
                        receptor.linea(texto)
                if len(bufer) > 4096:  # basura sin saltos de línea
                    bufer = b""

            ahora = time.monotonic()
            if ahora - ultimo_estado >= PERIODO_ESTADO_PI_S:
                ultimo_estado = ahora
                e = estado.leer()
                receptor.revisar_video(estado.video)
                if puerto.is_open:
                    msg = {"t": "pi", **{k: int(v) if isinstance(v, bool) else v for k, v in e.items()},
                           "fugas": receptor.fugas,
                           "fuga_m": -1 if receptor.ultima_fuga_m is None else round(receptor.ultima_fuga_m, 1)}
                    escribir((json.dumps(msg, separators=(",", ":")) + "\n").encode())
                receptor.estado_pi(e)
                receptor.reintentar_bases()

            if not puerto.is_open and ahora - ultimo_aviso > 30:
                ultimo_aviso = ahora
                log.warning("esperando a la S3: %s", getattr(puerto, "last_error", ""))

            time.sleep(0.01)
    except KeyboardInterrupt:
        log.info("fin: %d mensajes, %d lineas con error", receptor.mensajes, receptor.errores)
    finally:
        puerto.close()


if __name__ == "__main__":
    main()
