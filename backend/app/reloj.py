"""Hora y fecha "de casa" (Europe/Madrid por defecto). Los tests pueden fijar la hora."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from . import config

_fijada: datetime | None = None


def fijar(momento: datetime | None) -> None:
    """Solo para tests: fija la hora actual (con zona) o la libera con None."""
    global _fijada
    _fijada = momento


def ahora() -> datetime:
    if _fijada is not None:
        return _fijada.astimezone(config.zona())
    return datetime.now(config.zona())


def hoy() -> date:
    return ahora().date()


def ahora_utc_iso() -> str:
    return ahora().astimezone(timezone.utc).isoformat(timespec="seconds")


def lunes_de(dia: date) -> date:
    return dia - timedelta(days=dia.weekday())


def rango_periodo(periodo: str, dia: date) -> tuple[date, date]:
    """Primer y último día (incluidos) del periodo que contiene `dia`."""
    if periodo == "dia":
        return dia, dia
    if periodo == "semana":
        inicio = lunes_de(dia)
        return inicio, inicio + timedelta(days=6)
    if periodo == "mes":
        inicio = dia.replace(day=1)
        siguiente = (inicio + timedelta(days=32)).replace(day=1)
        return inicio, siguiente - timedelta(days=1)
    raise ValueError(f"Periodo desconocido: {periodo}")
