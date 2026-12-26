"""Proxy de alertas de Brain para Family Hub.

El token de Brain nunca sale del servidor: no se incluye en la respuesta ni se escribe en los registros.
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

CACHE_SEGUNDOS = 60.0
MAX_BYTES = 1_000_000
TIPOS = ("todos", "vencimiento", "garantia")
CAMPOS_ITEM = (
    "document_id",
    "titulo",
    "fecha",
    "dias_restantes",
    "tipo",
    "urgencia",
    "emisor",
    "ambito",
    "doc_type",
)

_cache: dict[tuple[int, str], tuple[float, dict[str, Any]]] = {}
_lock = threading.Lock()


def limpiar_cache() -> None:
    """Vacía la caché en memoria. Útil en tests."""
    with _lock:
        _cache.clear()


def _url() -> str:
    return os.environ.get("BRAIN_API_URL", "").strip().rstrip("/")


def _token() -> str:
    return os.environ.get("BRAIN_API_TOKEN", "").strip()


def _timeout() -> float:
    try:
        valor = float(os.environ.get("BRAIN_API_TIMEOUT", "4").strip() or 4)
    except ValueError:
        return 4.0
    return valor if valor > 0 else 4.0


def configurado() -> bool:
    return bool(_url() and _token())


def _resumen_vacio() -> dict[str, int]:
    return {"total": 0, "alta": 0, "media": 0, "baja": 0}


def _sin_configurar() -> dict[str, Any]:
    return {
        "configured": False,
        "disponible": False,
        "items": [],
        "resumen": _resumen_vacio(),
    }


def _degradado(mensaje: str) -> dict[str, Any]:
    return {
        "configured": True,
        "disponible": False,
        "items": [],
        "resumen": _resumen_vacio(),
        "error": mensaje,
    }


def _redactar(valor: Any, token: str) -> Any:
    if not token or len(token) < 8:
        return valor
    if isinstance(valor, str):
        return valor.replace(token, "***")
    if isinstance(valor, list):
        return [_redactar(v, token) for v in valor]
    if isinstance(valor, dict):
        return {k: _redactar(v, token) for k, v in valor.items()}
    return valor


def _entero(valor: Any, defecto: int = 0) -> int:
    try:
        return int(valor)
    except (TypeError, ValueError):
        return defecto


def _normalizar_item(bruto: Any, token: str) -> dict[str, Any] | None:
    if not isinstance(bruto, dict):
        return None
    item: dict[str, Any] = {}
    for campo in CAMPOS_ITEM:
        if campo in bruto:
            item[campo] = bruto[campo]
    titulo = item.get("titulo")
    item["titulo"] = str(titulo).strip() if titulo else "Documento"
    tipo = str(item.get("tipo") or "vencimiento").strip().lower()
    item["tipo"] = tipo if tipo in ("vencimiento", "garantia") else "vencimiento"
    urgencia = str(item.get("urgencia") or "baja").strip().lower()
    item["urgencia"] = urgencia if urgencia in ("alta", "media", "baja") else "baja"
    item["dias_restantes"] = _entero(item.get("dias_restantes"), 0)
    if item.get("fecha") is not None:
        item["fecha"] = str(item["fecha"])
    if item.get("document_id") is not None:
        item["document_id"] = str(item["document_id"])
    if item.get("emisor") is not None:
        item["emisor"] = str(item["emisor"])
    return _redactar(item, token)


def _resumen_de(items: list[dict[str, Any]], bruto: Any) -> dict[str, int]:
    resumen = _resumen_vacio()
    if isinstance(bruto, dict) and any(clave in bruto for clave in ("alta", "media", "baja")):
        for clave in ("alta", "media", "baja"):
            resumen[clave] = max(0, _entero(bruto.get(clave), 0))
    else:
        for item in items:
            urgencia = item.get("urgencia")
            if urgencia in ("alta", "media", "baja"):
                resumen[urgencia] += 1
    resumen["total"] = len(items)
    return resumen


def _pedir_brain(dias: int, tipo: str) -> dict[str, Any]:
    url = _url()
    token = _token()
    consulta = urllib.parse.urlencode({"dias": dias, "tipo": tipo})
    destino = f"{url}/api/v1/bridge/familyhub/alertas?{consulta}"
    peticion = urllib.request.Request(
        destino,
        method="GET",
        headers={
            "Accept": "application/json",
            "Authorization": f"Bearer {token}",
            "User-Agent": "FamilyHub",
        },
    )
    with urllib.request.urlopen(peticion, timeout=_timeout()) as respuesta:
        cuerpo = respuesta.read(MAX_BYTES)
    datos = json.loads(cuerpo.decode("utf-8"))
    if not isinstance(datos, dict):
        raise ValueError("respuesta inválida")
    return datos


def _transformar(datos: dict[str, Any], dias: int, tipo: str) -> dict[str, Any]:
    token = _token()
    brutos = datos.get("items")
    if not isinstance(brutos, list):
        raise ValueError("respuesta inválida")
    items: list[dict[str, Any]] = []
    for bruto in brutos:
        item = _normalizar_item(bruto, token)
        if item is not None:
            items.append(item)
    return {
        "configured": True,
        "disponible": True,
        "dias": dias,
        "tipo": tipo,
        "items": items,
        "resumen": _resumen_de(items, datos.get("resumen")),
    }


def obtener_alertas(dias: int = 30, tipo: str = "todos", refrescar: bool = False) -> dict[str, Any]:
    """Devuelve las alertas de Brain, degradando en silencio si no está configurado o no responde."""
    if not configurado():
        return _sin_configurar()

    clave = (dias, tipo)
    ahora = time.monotonic()
    if not refrescar:
        with _lock:
            guardado = _cache.get(clave)
            if guardado and ahora - guardado[0] < CACHE_SEGUNDOS:
                return json.loads(json.dumps(guardado[1]))

    try:
        datos = _pedir_brain(dias, tipo)
        resultado = _transformar(datos, dias, tipo)
    except TimeoutError:
        resultado = _degradado("Brain no responde a tiempo")
    except urllib.error.HTTPError as exc:
        resultado = _degradado(f"Brain respondió con error {exc.code}")
    except urllib.error.URLError as exc:
        motivo = getattr(exc, "reason", None)
        if isinstance(motivo, TimeoutError) or "timed out" in str(motivo).lower():
            resultado = _degradado("Brain no responde a tiempo")
        else:
            resultado = _degradado("Brain no está disponible")
    except (ValueError, json.JSONDecodeError, OSError):
        resultado = _degradado("Brain no está disponible")
    except Exception:
        resultado = _degradado("Brain no está disponible")

    resultado = _redactar(resultado, _token())
    with _lock:
        _cache[clave] = (time.monotonic(), json.loads(json.dumps(resultado)))
    return resultado
