"""Puerto serie que se reabre solo tras una desconexión, con espera creciente entre intentos.

Copiado de ELYOS_ADC (adc_vehicle_io/reconnect.py). Sin pyserial: recibe la función que abre el puerto (p. ej. `lambda: serial.Serial(...)`),
así se prueba en la PC con un puerto falso o con un pty. `serial.SerialException` hereda de OSError,
por eso basta con atrapar OSError.

- Si el puerto no existe al arrancar, el receptor sigue vivo y reintenta.
- Si una lectura o escritura falla (USB desconectado), cierra el puerto y reintenta abrirlo:
  primero a los `backoff_min_s`, luego al doble cada vez, hasta `backoff_max_s`.
- `on_open(reconnect)` avisa cada apertura (`reconnect` es False solo la primera vez), para que el
  receptor reinicie su búfer; `on_lost(exc)` avisa cada pérdida.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any


class ReconnectingPort:
    def __init__(
        self,
        open_fn: Callable[[], Any],
        *,
        backoff_min_s: float = 0.1,
        backoff_max_s: float = 2.0,
        on_open: Callable[[bool], None] | None = None,
        on_lost: Callable[[OSError], None] | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._open_fn = open_fn
        self.backoff_min_s = backoff_min_s
        self.backoff_max_s = backoff_max_s
        self._on_open = on_open
        self._on_lost = on_lost
        self._clock = clock
        self.port: Any = None
        self._delay = backoff_min_s
        self._next_try = 0.0  # el primer intento es inmediato
        self.opens = 0  # aperturas exitosas (la primera más las reconexiones)
        self.last_error: str | None = None

    @property
    def is_open(self) -> bool:
        return self.port is not None

    @property
    def reconnects(self) -> int:
        return max(self.opens - 1, 0)

    def ensure_open(self) -> bool:
        """True si hay puerto abierto; si no lo hay y ya toca, intenta abrirlo."""
        if self.port is not None:
            return True
        now = self._clock()
        if now < self._next_try:
            return False
        try:
            self.port = self._open_fn()
        except OSError as exc:
            self._schedule_retry(exc, now)
            return False
        self.opens += 1
        self._delay = self.backoff_min_s
        self.last_error = None
        if self._on_open:
            self._on_open(self.opens > 1)
        return True

    def read(self) -> bytes:
        """Lo que haya en el búfer (sin bloquear); b"" sin puerto o si se acaba de perder."""
        if not self.ensure_open():
            return b""
        try:
            return self.port.read(self.port.in_waiting or 1)
        except OSError as exc:
            self._lost(exc)
            return b""

    def write(self, data: bytes) -> bool:
        if not self.ensure_open():
            return False
        try:
            self.port.write(data)
        except OSError as exc:
            self._lost(exc)
            return False
        return True

    def close(self) -> None:
        if self.port is not None:
            try:
                self.port.close()
            except OSError:
                pass
            self.port = None

    def _lost(self, exc: OSError) -> None:
        self.close()
        self._schedule_retry(exc, self._clock())
        if self._on_lost:
            self._on_lost(exc)

    def _schedule_retry(self, exc: OSError, now: float) -> None:
        self.last_error = str(exc)
        self._next_try = now + self._delay
        self._delay = min(self._delay * 2.0, self.backoff_max_s)
