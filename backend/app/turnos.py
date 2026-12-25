"""Turno de trabajo de Pablo leído de su calendario de Google (dirección iCal privada).

La dirección vive solo en el servidor (`FAMILYHUB_TURNOS_ICS_URL` en /etc/familyhub.env) y nunca se envía
al navegador. Se descarga como mucho cada 15 minutos, con 5 s de espera máxima, y si falla la red se usa
la última copia buena (o no se enseña nada). Solo biblioteca estándar.
"""
from __future__ import annotations

import re
import threading
import time
import unicodedata
import urllib.request
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import config, reloj

CACHE_SEGUNDOS = 15 * 60
TIMEOUT_SEGUNDOS = 5
MAX_BYTES = 5 * 1024 * 1024

PREFIJOS = ("turno", "guardia", "libranza", "vacaciones", "peonada")
MARCAS_DESCRIPCION = ("rotatorio", "perfusion")

_lock = threading.Lock()
_cache: dict = {"url": None, "momento": 0.0, "eventos": None, "fallo": None}


def _sin_acentos(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn").lower()


def desplegar(texto: str) -> list[str]:
    """Deshace el plegado de líneas de RFC 5545 (una línea que sigue empieza por espacio o tabulador)."""
    lineas: list[str] = []
    for linea in texto.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if linea[:1] in (" ", "\t") and lineas:
            lineas[-1] += linea[1:]
        else:
            lineas.append(linea)
    return lineas


def _desescapar(valor: str) -> str:
    salida = []
    i = 0
    while i < len(valor):
        c = valor[i]
        if c == "\\" and i + 1 < len(valor):
            siguiente = valor[i + 1]
            salida.append("\n" if siguiente in "nN" else siguiente)
            i += 2
            continue
        salida.append(c)
        i += 1
    return "".join(salida)


def _propiedad(linea: str) -> tuple[str, dict[str, str], str] | None:
    if ":" not in linea:
        return None
    izquierda, valor = linea.split(":", 1)
    partes = izquierda.split(";")
    nombre = partes[0].strip().upper()
    params = {}
    for p in partes[1:]:
        if "=" in p:
            k, v = p.split("=", 1)
            params[k.strip().upper()] = v.strip().strip('"')
    return nombre, params, valor


def _fecha(valor: str, params: dict[str, str]) -> tuple[date, bool] | None:
    """Devuelve (fecha de casa, es_todo_el_dia)."""
    valor = valor.strip()
    try:
        if params.get("VALUE", "").upper() == "DATE" or (len(valor) == 8 and "T" not in valor):
            return datetime.strptime(valor[:8], "%Y%m%d").date(), True
        if valor.endswith("Z"):
            momento = datetime.strptime(valor, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
            return momento.astimezone(config.zona()).date(), False
        momento = datetime.strptime(valor[:15], "%Y%m%dT%H%M%S")
        tzid = params.get("TZID")
        if tzid:
            try:
                momento = momento.replace(tzinfo=ZoneInfo(tzid)).astimezone(config.zona())
            except Exception:  # zona desconocida: se toma como hora de casa
                pass
        return momento.date(), False
    except ValueError:
        return None


def es_turno(titulo: str, descripcion: str) -> bool:
    t = _sin_acentos(titulo.strip())
    if any(t == p or t.startswith(p + " ") or t.startswith(p + ":") for p in PREFIJOS):
        return True
    d = _sin_acentos(descripcion)
    return any(m in d for m in MARCAS_DESCRIPCION)


def parsear_ics(texto: str) -> list[dict]:
    """Eventos de turno/guardia: [{titulo, descripcion, inicio, fin}] con fin exclusivo."""
    eventos: list[dict] = []
    actual: dict | None = None
    for linea in desplegar(texto):
        arriba = linea.strip().upper()
        if arriba == "BEGIN:VEVENT":
            actual = {}
            continue
        if arriba == "END:VEVENT":
            if actual is not None:
                _cerrar(actual, eventos)
            actual = None
            continue
        if actual is None:
            continue
        prop = _propiedad(linea)
        if not prop:
            continue
        nombre, params, valor = prop
        if nombre in ("SUMMARY", "DESCRIPTION"):
            actual[nombre] = _desescapar(valor).strip()
        elif nombre in ("DTSTART", "DTEND"):
            f = _fecha(valor, params)
            if f:
                actual[nombre] = f
        elif nombre == "DURATION":
            actual["DURATION"] = valor.strip()
        elif nombre == "STATUS":
            actual["STATUS"] = valor.strip().upper()
    return eventos


def _duracion(texto: str) -> timedelta | None:
    m = re.fullmatch(r"([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", texto or "")
    if not m:
        return None
    _, semanas, dias, horas, minutos, segundos = m.groups()
    return timedelta(
        weeks=int(semanas or 0), days=int(dias or 0), hours=int(horas or 0),
        minutes=int(minutos or 0), seconds=int(segundos or 0),
    )


def _cerrar(actual: dict, eventos: list[dict]) -> None:
    if "DTSTART" not in actual or actual.get("STATUS") == "CANCELLED":
        return
    titulo = actual.get("SUMMARY", "")
    descripcion = actual.get("DESCRIPTION", "")
    if not es_turno(titulo, descripcion):
        return
    inicio, todo_el_dia = actual["DTSTART"]
    if "DTEND" in actual:
        fin = actual["DTEND"][0]
    elif "DURATION" in actual and _duracion(actual["DURATION"]):
        fin = inicio + _duracion(actual["DURATION"])
    else:
        fin = inicio + timedelta(days=1) if todo_el_dia else inicio
    if fin <= inicio:
        fin = inicio + timedelta(days=1)
    eventos.append({"titulo": titulo or "Turno", "descripcion": descripcion, "inicio": inicio, "fin": fin})


def detalle_de(descripcion: str) -> str:
    """Detalle corto: puesto y guardia localizada si vienen en la descripción."""
    puesto, guardia = [], []
    for linea in descripcion.splitlines():
        limpia = linea.strip()
        clave = _sin_acentos(limpia)
        if clave.startswith("puesto:") or clave.startswith("guardia localizada:"):
            valor = limpia.split(":", 1)[1].strip()
            if valor and _sin_acentos(valor) not in ("no", "ninguna", "-", "ninguno"):
                (puesto if clave.startswith("puesto:") else guardia).append(
                    valor if clave.startswith("puesto:") else f"Guardia localizada {valor}"
                )
    return " · ".join(puesto + guardia)


def turno_del_dia(eventos: list[dict], dia: date) -> dict | None:
    del_dia = [e for e in eventos if e["inicio"] <= dia < e["fin"]]
    if not del_dia:
        return None
    titulos = list(dict.fromkeys(e["titulo"] for e in del_dia))
    detalles = list(dict.fromkeys(d for d in (detalle_de(e["descripcion"]) for e in del_dia) if d))
    return {"titulo": " · ".join(titulos), "detalle": " · ".join(detalles)}


def descargar(url: str) -> str:
    if not url.lower().startswith(("https://", "http://", "webcal://")):
        raise ValueError("Dirección de calendario no válida")
    if url.lower().startswith("webcal://"):
        url = "https://" + url[len("webcal://"):]
    peticion = urllib.request.Request(url, headers={"User-Agent": "FamilyHub"})
    with urllib.request.urlopen(peticion, timeout=TIMEOUT_SEGUNDOS) as respuesta:
        return respuesta.read(MAX_BYTES).decode("utf-8", errors="replace")


def _eventos(url: str) -> list[dict] | None:
    ahora = time.monotonic()
    with _lock:
        if _cache["url"] == url and _cache["eventos"] is not None and ahora - _cache["momento"] < CACHE_SEGUNDOS:
            return _cache["eventos"]
        if _cache["url"] == url and _cache["fallo"] and ahora - _cache["fallo"] < 60:
            return _cache["eventos"]
    try:
        eventos = parsear_ics(descargar(url))
    except Exception:  # red, formato…: fallo silencioso
        with _lock:
            _cache["fallo"] = ahora
            if _cache["url"] != url:
                _cache.update({"url": url, "eventos": None})
            return _cache["eventos"]
    with _lock:
        _cache.update({"url": url, "momento": ahora, "eventos": eventos, "fallo": None})
    return eventos


def reiniciar_cache() -> None:
    with _lock:
        _cache.update({"url": None, "momento": 0.0, "eventos": None, "fallo": None})


def turno_trabajo() -> dict:
    url = config.turnos_ics_url()
    if not url:
        return {"configurado": False, "hoy": None, "manana": None}
    eventos = _eventos(url)
    if eventos is None:
        return {"configurado": False, "hoy": None, "manana": None}
    hoy = reloj.hoy()
    return {
        "configurado": True,
        "hoy": turno_del_dia(eventos, hoy),
        "manana": turno_del_dia(eventos, hoy + timedelta(days=1)),
    }


def turnos_en_rango(desde: date, hasta: date) -> dict[str, dict | None] | None:
    """Turno de Pablo para cada día entre ``desde`` y ``hasta`` (incluidos), con la misma caché del iCal.

    Devuelve {"AAAA-MM-DD": {"titulo", "detalle"} | None}, o None si el calendario no está configurado o no se pudo leer.
    """
    url = config.turnos_ics_url()
    if not url:
        return None
    eventos = _eventos(url)
    if eventos is None:
        return None
    salida: dict[str, dict | None] = {}
    dia = desde
    while dia <= hasta:
        salida[dia.isoformat()] = turno_del_dia(eventos, dia)
        dia += timedelta(days=1)
    return salida
