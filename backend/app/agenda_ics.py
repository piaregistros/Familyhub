"""Agenda familiar leída del calendario iCal privado «Familia Iniesta Cabarique» (solo lectura).

La dirección vive solo en el servidor (`FAMILYHUB_AGENDA_ICS_URL`) y nunca se envía al navegador.
Reutiliza el lector ICS de `turnos.py` (stdlib, líneas plegadas RFC 5545). Caché en memoria de 15 minutos,
5 s de espera máxima y fallo silencioso (se usa la última copia buena o ningún evento).
"""
from __future__ import annotations

import hashlib
import threading
import time
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import config, turnos

CACHE_SEGUNDOS = 15 * 60

_lock = threading.Lock()
_cache: dict = {"url": None, "momento": 0.0, "eventos": None, "fallo": None}


def _instante(valor: str, params: dict[str, str]) -> tuple[datetime | date, bool] | None:
    """(fecha, True) si es de todo el día; (datetime en hora de casa, False) si tiene hora."""
    valor = valor.strip()
    zona = config.zona()
    try:
        if params.get("VALUE", "").upper() == "DATE" or (len(valor) == 8 and "T" not in valor):
            return datetime.strptime(valor[:8], "%Y%m%d").date(), True
        if valor.endswith("Z"):
            momento = datetime.strptime(valor, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
            return momento.astimezone(zona), False
        momento = datetime.strptime(valor[:15], "%Y%m%dT%H%M%S")
        tzid = params.get("TZID")
        if tzid:
            try:
                return momento.replace(tzinfo=ZoneInfo(tzid)).astimezone(zona), False
            except Exception:  # zona desconocida: se toma como hora de casa
                pass
        return momento.replace(tzinfo=zona), False
    except ValueError:
        return None


def _leer_vevents(texto: str) -> list[dict]:
    eventos: list[dict] = []
    actual: dict | None = None
    for linea in turnos.desplegar(texto):
        arriba = linea.strip().upper()
        if arriba == "BEGIN:VEVENT":
            actual = {"EXDATE": []}
            continue
        if arriba == "END:VEVENT":
            if actual is not None and "DTSTART" in actual and actual.get("STATUS") != "CANCELLED":
                eventos.append(actual)
            actual = None
            continue
        if actual is None:
            continue
        prop = turnos._propiedad(linea)
        if not prop:
            continue
        nombre, params, valor = prop
        if nombre in ("SUMMARY", "DESCRIPTION", "UID", "RRULE", "LOCATION"):
            actual[nombre] = turnos._desescapar(valor).strip()
        elif nombre in ("DTSTART", "DTEND"):
            f = _instante(valor, params)
            if f:
                actual[nombre] = f
        elif nombre == "DURATION":
            actual["DURATION"] = valor.strip()
        elif nombre == "STATUS":
            actual["STATUS"] = valor.strip().upper()
        elif nombre == "EXDATE":
            for parte in valor.split(","):
                f = _instante(parte, params)
                if f:
                    actual["EXDATE"].append(f[0].date() if isinstance(f[0], datetime) else f[0])
        elif nombre == "RECURRENCE-ID":
            actual["RECURRENCE-ID"] = True
    return eventos


def _regla(rrule: str) -> dict[str, str]:
    partes = {}
    for p in (rrule or "").split(";"):
        if "=" in p:
            k, v = p.split("=", 1)
            partes[k.strip().upper()] = v.strip()
    return partes


def _id(uid: str, dia: date, titulo: str) -> str:
    base = f"{uid}|{dia.isoformat()}|{titulo}"
    return "ics-" + hashlib.sha1(base.encode("utf-8")).hexdigest()[:16]


def _ocurrencia(ev: dict, inicio_dia: date) -> list[dict]:
    """Filas (una por día que ocupa el evento) a partir del día de inicio de esta ocurrencia."""
    comienzo, todo_el_dia = ev["DTSTART"]
    dias_dur = 0
    hora_inicio = hora_fin = None
    if todo_el_dia:
        if "DTEND" in ev and ev["DTEND"][1]:
            dias_dur = (ev["DTEND"][0] - comienzo).days - 1
        elif "DURATION" in ev and turnos._duracion(ev["DURATION"]):
            dias_dur = turnos._duracion(ev["DURATION"]).days - 1
    else:
        hora_inicio = comienzo.strftime("%H:%M")
        fin = None
        if "DTEND" in ev and not ev["DTEND"][1]:
            fin = ev["DTEND"][0]
        elif "DURATION" in ev and turnos._duracion(ev["DURATION"]):
            fin = comienzo + turnos._duracion(ev["DURATION"])
        if fin is not None:
            dias_dur = (fin.date() - comienzo.date()).days
            if fin.date() > comienzo.date() and fin.hour == 0 and fin.minute == 0:
                dias_dur -= 1
            if dias_dur <= 0:
                hora_fin = fin.strftime("%H:%M")
    dias_dur = max(0, dias_dur)
    titulo = ev.get("SUMMARY") or "(Sin título)"
    uid = ev.get("UID") or titulo
    filas = []
    for i in range(dias_dur + 1):
        dia = inicio_dia + timedelta(days=i)
        filas.append({
            "id": _id(uid, dia, titulo) if dias_dur == 0 else _id(uid, inicio_dia, titulo) + f"-{i}",
            "titulo": titulo,
            "miembro_id": None,
            "fecha": dia.isoformat(),
            "hora_inicio": hora_inicio if i == 0 else None,
            "hora_fin": hora_fin if i == 0 else None,
            "nota": None,
            "origen": "ics",
        })
    return filas


def _sumar_anios(dia: date, n: int) -> date | None:
    try:
        return dia.replace(year=dia.year + n)
    except ValueError:  # 29 de febrero
        return None


def expandir(eventos: list[dict], desde: date, hasta: date) -> list[dict]:
    filas: list[dict] = []
    for ev in eventos:
        if ev.get("RECURRENCE-ID"):
            continue  # excepciones sueltas de una serie: se ignora la modificación, no se duplica
        comienzo = ev["DTSTART"][0]
        inicio_dia = comienzo.date() if isinstance(comienzo, datetime) else comienzo
        regla = _regla(ev.get("RRULE", ""))
        if regla.get("FREQ") == "YEARLY":
            intervalo = max(1, int(regla.get("INTERVAL", "1") or 1))
            hasta_regla = None
            if regla.get("UNTIL"):
                u = _instante(regla["UNTIL"], {})
                if u:
                    hasta_regla = u[0].date() if isinstance(u[0], datetime) else u[0]
            cuenta = int(regla["COUNT"]) if regla.get("COUNT", "").isdigit() else None
            n = 0
            k = 0
            while True:
                dia = _sumar_anios(inicio_dia, k * intervalo)
                k += 1
                if dia is None:
                    continue
                if dia > hasta + timedelta(days=31) or (hasta_regla and dia > hasta_regla):
                    break
                n += 1
                if cuenta is not None and n > cuenta:
                    break
                if dia in ev["EXDATE"]:
                    continue
                filas.extend(_ocurrencia(ev, dia))
                if k > 400:
                    break
        elif regla.get("FREQ"):
            # Otras recurrencias (semanales, mensuales…) no se expanden: solo la primera vez.
            if inicio_dia not in ev["EXDATE"]:
                filas.extend(_ocurrencia(ev, inicio_dia))
        else:
            filas.extend(_ocurrencia(ev, inicio_dia))
    dentro = [f for f in filas if desde.isoformat() <= f["fecha"] <= hasta.isoformat()]
    return dentro


def parsear_agenda(texto: str, desde: date, hasta: date) -> list[dict]:
    return expandir(_leer_vevents(texto), desde, hasta)


def _eventos_crudos(url: str) -> list[dict] | None:
    ahora = time.monotonic()
    with _lock:
        if _cache["url"] == url and _cache["eventos"] is not None and ahora - _cache["momento"] < CACHE_SEGUNDOS:
            return _cache["eventos"]
        if _cache["url"] == url and _cache["fallo"] and ahora - _cache["fallo"] < 60:
            return _cache["eventos"]
    try:
        eventos = _leer_vevents(turnos.descargar(url))
    except Exception:  # red o formato: fallo silencioso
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


def eventos_agenda(desde: date, hasta: date) -> list[dict]:
    url = config.agenda_ics_url()
    if not url:
        return []
    eventos = _eventos_crudos(url)
    if not eventos:
        return []
    return expandir(eventos, desde, hasta)


def mezclar(locales: list[dict], desde: date, hasta: date) -> list[dict]:
    """Eventos locales (origen «local») + los del calendario familiar, ordenados por fecha, hora y título."""
    todos = [{**e, "origen": e.get("origen") or "local"} for e in locales]
    todos.extend(eventos_agenda(desde, hasta))
    todos.sort(key=lambda e: (e["fecha"], e.get("hora_inicio") or "00:00", e["titulo"]))
    return todos
