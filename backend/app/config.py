"""Configuración por variables de entorno (ver deploy/familyhub.env.example)."""
from __future__ import annotations

import os
from pathlib import Path
from zoneinfo import ZoneInfo

RAIZ = Path(__file__).resolve().parents[2]


def _bool(nombre: str, defecto: bool = False) -> bool:
    valor = os.environ.get(nombre)
    if valor is None:
        return defecto
    return valor.strip().lower() in {"1", "true", "si", "sí", "yes", "on"}


def db_path() -> str:
    return os.environ.get("FAMILYHUB_DB", str(RAIZ / "backend" / "data" / "familyhub.db"))


def static_dir() -> Path:
    return Path(os.environ.get("FAMILYHUB_STATIC", str(RAIZ / "dist")))


def zona() -> ZoneInfo:
    return ZoneInfo(os.environ.get("FAMILYHUB_TZ", "Europe/Madrid"))


def semilla() -> str:
    """Datos con los que se crea una base de datos vacía: real | demo | vacio."""
    return os.environ.get("FAMILYHUB_SEMILLA", "real").strip().lower()


def pin_inicial() -> str | None:
    valor = os.environ.get("FAMILYHUB_PIN_INICIAL", "").strip()
    return valor or None


def secreto() -> str | None:
    valor = os.environ.get("FAMILYHUB_SECRET", "").strip()
    return valor or None


def cookie_segura() -> bool:
    return _bool("FAMILYHUB_COOKIE_SECURE", False)


def minutos_sesion_adulto() -> int:
    return int(os.environ.get("FAMILYHUB_SESION_MINUTOS", "15"))


def google_client_id() -> str:
    return os.environ.get("FAMILYHUB_GOOGLE_CLIENT_ID", "").strip()


def turnos_ics_url() -> str:
    """Dirección iCal privada del calendario de turnos de Pablo (opcional). Nunca se envía al navegador."""
    return os.environ.get("FAMILYHUB_TURNOS_ICS_URL", "").strip()


def agenda_ics_url() -> str:
    """Dirección iCal privada del calendario familiar (opcional). Nunca se envía al navegador."""
    return os.environ.get("FAMILYHUB_AGENDA_ICS_URL", "").strip()


def ia_url() -> str:
    """URL base de la IA local compatible con OpenAI (LM Studio en el Mac mini), p. ej. http://100.68.49.74:1234/v1.
    Solo la usa el servidor; nunca se envía al navegador."""
    return os.environ.get("FAMILYHUB_IA_URL", "").strip().rstrip("/")


def ia_modelo() -> str:
    """Modelo de la IA local. Vacío = el primero que devuelva GET {url}/models."""
    return os.environ.get("FAMILYHUB_IA_MODELO", "").strip()


def ia_timeout() -> float:
    try:
        valor = float(os.environ.get("FAMILYHUB_IA_TIMEOUT", "25").strip() or 25)
    except ValueError:
        return 25.0
    return valor if valor > 0 else 25.0
