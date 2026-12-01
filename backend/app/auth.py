"""PIN de adulto.

- El PIN se guarda solo como hash PBKDF2-SHA256 con sal (nunca en claro).
- Al validarlo se entrega una cookie firmada (HttpOnly, SameSite=Strict) que caduca a los N minutos.
- Cambiar el PIN invalida todas las sesiones abiertas.
- Tras varios intentos fallidos se bloquea temporalmente (por IP y de forma global).
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import sqlite3
import threading
import time

from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from . import config
from .db import escribir_meta, leer_meta, subir_revision

ITERACIONES = 240_000
COOKIE = "fh_adulto"
_PIN_VALIDO = re.compile(r"^\d{4,8}$")

FALLOS_POR_IP = 5
BLOQUEO_IP_SEG = 5 * 60
FALLOS_GLOBALES = 20
VENTANA_GLOBAL_SEG = 15 * 60


class PinError(Exception):
    def __init__(self, mensaje: str, estado: int = 401):
        super().__init__(mensaje)
        self.mensaje = mensaje
        self.estado = estado


def hash_pin(pin: str, sal: bytes | None = None, iteraciones: int = ITERACIONES) -> str:
    sal = sal or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", pin.encode(), sal, iteraciones)
    return f"pbkdf2_sha256${iteraciones}${sal.hex()}${digest.hex()}"


def verificar_hash(pin: str, guardado: str) -> bool:
    try:
        algoritmo, iteraciones, sal, digest = guardado.split("$")
    except ValueError:
        return False
    if algoritmo != "pbkdf2_sha256":
        return False
    calculado = hashlib.pbkdf2_hmac("sha256", pin.encode(), bytes.fromhex(sal), int(iteraciones))
    return hmac.compare_digest(calculado.hex(), digest)


def validar_formato(pin: str) -> str:
    pin = (pin or "").strip()
    if not _PIN_VALIDO.match(pin):
        raise PinError("El PIN debe tener entre 4 y 8 cifras", 400)
    return pin


def pin_configurado(conn: sqlite3.Connection) -> bool:
    return bool(leer_meta(conn, "pin_hash"))


def pin_es_inicial(conn: sqlite3.Connection) -> bool:
    return leer_meta(conn, "pin_inicial") == "1"


def establecer_pin(conn: sqlite3.Connection, pin: str, inicial: bool = False) -> None:
    pin = validar_formato(pin)
    escribir_meta(conn, "pin_hash", hash_pin(pin))
    escribir_meta(conn, "pin_inicial", "1" if inicial else "0")
    subir_revision(conn)


def asegurar_pin_inicial(conn: sqlite3.Connection) -> None:
    """Primer arranque: si no hay PIN y el entorno trae FAMILYHUB_PIN_INICIAL, se guarda su hash."""
    if pin_configurado(conn):
        return
    inicial = config.pin_inicial()
    if inicial:
        establecer_pin(conn, inicial, inicial=True)


def secreto(conn: sqlite3.Connection) -> str:
    valor = config.secreto()
    if valor:
        return valor
    guardado = leer_meta(conn, "secreto_sesion")
    if not guardado:
        guardado = secrets.token_hex(32)
        escribir_meta(conn, "secreto_sesion", guardado)
    return guardado


def _serializador(conn: sqlite3.Connection) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(secreto(conn), salt="familyhub-adulto")


def _huella(conn: sqlite3.Connection) -> str:
    return hashlib.sha256((leer_meta(conn, "pin_hash") or "").encode()).hexdigest()[:16]


def crear_token(conn: sqlite3.Connection) -> str:
    return _serializador(conn).dumps({"h": _huella(conn), "t": int(time.time())})


def token_valido(conn: sqlite3.Connection, token: str | None) -> dict | None:
    if not token or not pin_configurado(conn):
        return None
    maximo = config.minutos_sesion_adulto() * 60
    try:
        datos = _serializador(conn).loads(token, max_age=maximo)
    except (BadSignature, SignatureExpired):
        return None
    if datos.get("h") != _huella(conn):
        return None
    return {"expira": int(datos.get("t", 0)) + maximo}


class Limitador:
    """Bloqueo de intentos fallidos en memoria (el servicio corre con un único proceso)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._por_ip: dict[str, tuple[int, float]] = {}
        self._globales: list[float] = []

    def comprobar(self, ip: str) -> None:
        ahora = time.monotonic()
        with self._lock:
            fallos, hasta = self._por_ip.get(ip, (0, 0.0))
            if hasta > ahora:
                raise PinError(f"Demasiados intentos. Espera {int(hasta - ahora) // 60 + 1} min.", 429)
            self._globales = [t for t in self._globales if ahora - t < VENTANA_GLOBAL_SEG]
            if len(self._globales) >= FALLOS_GLOBALES:
                raise PinError("Demasiados intentos fallidos. El PIN está bloqueado unos minutos.", 429)

    def fallo(self, ip: str) -> None:
        ahora = time.monotonic()
        with self._lock:
            fallos, _ = self._por_ip.get(ip, (0, 0.0))
            fallos += 1
            hasta = ahora + BLOQUEO_IP_SEG if fallos >= FALLOS_POR_IP else 0.0
            self._por_ip[ip] = (0 if hasta else fallos, hasta)
            self._globales.append(ahora)

    def acierto(self, ip: str) -> None:
        with self._lock:
            self._por_ip.pop(ip, None)

    def reiniciar(self) -> None:
        with self._lock:
            self._por_ip.clear()
            self._globales.clear()


limitador = Limitador()


def comprobar_pin(conn: sqlite3.Connection, pin: str, ip: str) -> None:
    if not pin_configurado(conn):
        raise PinError("Todavía no hay PIN de adulto. Créalo con: familyhub-pin (ver docs/DESPLIEGUE.md)", 409)
    limitador.comprobar(ip)
    if not verificar_hash((pin or "").strip(), leer_meta(conn, "pin_hash") or ""):
        limitador.fallo(ip)
        raise PinError("PIN incorrecto", 401)
    limitador.acierto(ip)
