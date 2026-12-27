"""Exportar / importar en JSON y conversión de los datos antiguos guardados en el navegador (localStorage)."""
from __future__ import annotations

import json
import sqlite3
from datetime import date, timedelta
from typing import Any

from . import reloj
from .db import escribir_meta, leer_meta, marcar_tareas_escolares, subir_revision, version_esquema
from .reglas import ErrorRegla, normalizar_disposicion

FORMATO = "familyhub"
VERSION_FORMATO = 1

# Orden de inserción (respeta las claves ajenas); el borrado va al revés.
TABLAS = [
    "miembro",
    "opcion_desayuno",
    "opcion_cena",
    "tarea",
    "recompensa",
    "movimiento",
    "tarea_hecha",
    "canje",
    "evento",
    "desayuno",
    "cena",
    "comida",
    "almuerzo",
    "comida_persona",
    "presencia",
    "compra_manual",
    "compra_estado",
    "estrella_meta",
    "happy_rush_persona",
    "happy_rush_sesion",
    "happy_rush_premio",
]
META_EXPORTABLE = ("disposicion", "modo_dia")


def _columnas(conn: sqlite3.Connection, tabla: str) -> list[str]:
    return [fila[1] for fila in conn.execute(f"PRAGMA table_info({tabla})")]


def exportar(conn: sqlite3.Connection) -> dict[str, Any]:
    datos: dict[str, Any] = {}
    for tabla in TABLAS:
        datos[tabla] = [dict(fila) for fila in conn.execute(f"SELECT * FROM {tabla} ORDER BY rowid")]
    meta = {clave: leer_meta(conn, clave) for clave in META_EXPORTABLE if leer_meta(conn, clave) is not None}
    return {
        "formato": FORMATO,
        "version_formato": VERSION_FORMATO,
        "version_esquema": version_esquema(),
        "exportado": reloj.ahora_utc_iso(),
        "meta": meta,
        "datos": datos,
    }


def importar(conn: sqlite3.Connection, copia: dict[str, Any]) -> dict[str, int]:
    """Sustituye TODO el contenido por el de la copia (restauración completa). El PIN no cambia."""
    if not isinstance(copia, dict) or copia.get("formato") != FORMATO:
        raise ErrorRegla("El fichero no es una copia de Family Hub")
    if int(copia.get("version_formato", 0)) > VERSION_FORMATO or int(copia.get("version_esquema", 0)) > version_esquema():
        raise ErrorRegla("La copia es de una versión más nueva de Family Hub: actualiza la app antes de importarla")
    datos = copia.get("datos")
    if not isinstance(datos, dict):
        raise ErrorRegla("La copia no contiene datos")
    escribir_meta(conn, "restaurando", "1")
    try:
        for tabla in reversed(TABLAS):
            conn.execute(f"DELETE FROM {tabla}")
        conn.execute("DELETE FROM sqlite_sequence WHERE name IN ('movimiento', 'tarea_hecha', 'canje')")
        cuentas: dict[str, int] = {}
        for tabla in TABLAS:
            columnas = _columnas(conn, tabla)
            filas = datos.get(tabla) or []
            if not isinstance(filas, list):
                raise ErrorRegla(f"La tabla {tabla} de la copia no es una lista")
            for fila in filas:
                if not isinstance(fila, dict):
                    raise ErrorRegla(f"Fila no válida en {tabla}")
                usadas = [c for c in columnas if c in fila]
                marcadores = ", ".join("?" for _ in usadas)
                try:
                    conn.execute(
                        f"INSERT INTO {tabla} ({', '.join(usadas)}) VALUES ({marcadores})",
                        [fila[c] for c in usadas],
                    )
                except sqlite3.IntegrityError as exc:
                    raise ErrorRegla(f"La copia tiene datos incoherentes en {tabla}: {exc}") from None
            cuentas[tabla] = len(filas)
            if tabla == "opcion_cena":
                # Copia anterior a los almuerzos de cole: los platos quedan como comida y cena (valores por defecto)
                # y se añaden los almuerzos de ejemplo si no hay ninguno.
                from .semilla import asegurar_almuerzos_base, marcar_platos_rapidos

                if any(isinstance(f, dict) and "rapido" not in f for f in filas):
                    marcar_platos_rapidos(conn)
                asegurar_almuerzos_base(conn)
            if tabla == "tarea" and any(isinstance(f, dict) and "tipo_dia" not in f for f in filas):
                # Copia anterior a la fase 2: recuperar qué tareas son de días de cole.
                marcar_tareas_escolares(conn)
        for clave, valor in (copia.get("meta") or {}).items():
            if clave in META_EXPORTABLE and isinstance(valor, str):
                escribir_meta(conn, clave, valor)
    finally:
        escribir_meta(conn, "restaurando", "0")
    # Copia anterior a FamilyStars: cada niño recupera su meta de ejemplo y el Happy Rush sus tareas.
    from .familystars import tras_importar

    tras_importar(conn)
    subir_revision(conn)
    return cuentas


# --------------------------------------------------------------------------- datos antiguos del navegador

_FRANJA = {"morning": "manana", "afternoon": "tarde", "evening": "noche"}
_DIAS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
_SECCION = {"chores": "tareas", "agenda": "agenda", "breakfast": "desayuno", "dinner": "cena", "rewards": "recompensas"}


def _lista(valor: Any) -> list[dict]:
    return [v for v in valor if isinstance(v, dict)] if isinstance(valor, list) else []


def _fecha_antigua(texto: Any, hoy: date) -> tuple[str, str | None]:
    """'Hoy', 'Mañana' o AAAA-MM-DD; cualquier otro texto libre se pone hoy y se guarda como nota."""
    valor = str(texto or "").strip()
    if not valor or valor.lower() == "hoy":
        return hoy.isoformat(), None
    if valor.lower() in ("mañana", "manana"):
        return (hoy + timedelta(days=1)).isoformat(), None
    try:
        return date.fromisoformat(valor).isoformat(), None
    except ValueError:
        return hoy.isoformat(), f"Fecha original: {valor}"


def convertir_navegador(local: dict[str, Any]) -> dict[str, Any]:
    """Convierte las claves ``familyHub_*`` de la versión antigua en una copia importable."""
    hoy = reloj.hoy()
    creado = reloj.ahora_utc_iso()
    lunes = reloj.lunes_de(hoy)
    seleccion_desayuno = local.get("familyHub_breakfast_selections") or {}
    if not isinstance(seleccion_desayuno, dict):
        seleccion_desayuno = {}
    miembros_antiguos = _lista(local.get("familyHub_members"))
    if not miembros_antiguos:
        raise ErrorRegla("No se han encontrado miembros en los datos del navegador")

    datos: dict[str, list] = {t: [] for t in TABLAS}
    ids = set()
    for orden, m in enumerate(miembros_antiguos):
        id_ = str(m.get("id") or f"m{orden + 1}")
        ids.add(id_)
        nino = id_ in seleccion_desayuno
        datos["miembro"].append({
            "id": id_, "nombre": str(m.get("name") or f"Miembro {orden + 1}")[:40], "avatar": str(m.get("avatar") or "🙂")[:8],
            "color": str(m.get("color") or "bg-blue-500")[:40], "rol": "nino" if nino else "adulto",
            "rutinas": int(nino), "desayuno": int(nino), "orden": orden, "activo": 1, "creado": creado,
        })
        puntos = int(m.get("points") or 0)
        if puntos > 0:
            datos["movimiento"].append({
                "miembro_id": id_, "puntos": puntos, "tipo": "importacion",
                "nota": "Saldo traído del navegador", "fecha": hoy.isoformat(), "creado": creado,
            })
    # Si alguien tiene tareas, que se vean sus rutinas.
    con_tareas = {str(c.get("memberId")) for c in _lista(local.get("familyHub_chores"))}
    for m in datos["miembro"]:
        if m["id"] in con_tareas:
            m["rutinas"] = 1

    for orden, o in enumerate(_lista(local.get("familyHub_breakfast_options"))):
        datos["opcion_desayuno"].append({
            "id": str(o.get("id") or f"d{orden}"), "etiqueta": str(o.get("label") or "Opción")[:80],
            "icono": str(o.get("icon") or "🍽️")[:8], "por_defecto": int(bool(o.get("isDefault"))), "orden": orden,
        })
    for orden, o in enumerate(_lista(local.get("familyHub_dinner_options"))):
        datos["opcion_cena"].append({
            "id": str(o.get("id") or f"c{orden}"), "etiqueta": str(o.get("label") or "Opción")[:80],
            "icono": str(o.get("icon") or "🍽️")[:8], "orden": orden,
        })

    for orden, c in enumerate(_lista(local.get("familyHub_chores"))):
        miembro_id = str(c.get("memberId"))
        if miembro_id not in ids:
            continue
        id_ = str(c.get("id") or f"t{orden}")
        recurrente = int(bool(c.get("recurring", True)))
        datos["tarea"].append({
            "id": id_, "titulo": str(c.get("title") or "Tarea")[:80], "miembro_id": miembro_id,
            "franja": _FRANJA.get(str(c.get("timeOfDay")), "manana"), "puntos": max(0, int(c.get("points") or 0)),
            "recurrente": recurrente, "orden": orden, "activa": 1, "creado": creado,
        })
        if c.get("completed"):
            # Sus puntos ya vienen dentro del saldo importado: se marca hecha sin movimiento.
            datos["tarea_hecha"].append({
                "tarea_id": id_, "miembro_id": miembro_id, "fecha": hoy.isoformat(), "puntos": 0,
                "movimiento_id": None, "creado": creado,
            })

    for orden, r in enumerate(_lista(local.get("familyHub_rewards"))):
        datos["recompensa"].append({
            "id": str(r.get("id") or f"r{orden}"), "titulo": str(r.get("title") or "Recompensa")[:80],
            "icono": str(r.get("icon") or "🎁")[:8], "coste": max(0, int(r.get("costPoints") or 0)),
            "limite": None, "periodo": None, "orden": orden, "activa": 1, "creado": creado,
        })

    for orden, e in enumerate(_lista(local.get("familyHub_events"))):
        fecha, nota = _fecha_antigua(e.get("date"), hoy)
        miembro_id = str(e.get("memberId")) if str(e.get("memberId")) in ids else None
        inicio = str(e.get("startTime") or "") or None
        fin = str(e.get("endTime") or "") or None
        datos["evento"].append({
            "id": str(e.get("id") or f"e{orden}"), "titulo": str(e.get("title") or "Evento")[:100], "miembro_id": miembro_id,
            "fecha": fecha, "hora_inicio": inicio, "hora_fin": fin if inicio else None, "nota": nota, "creado": creado,
        })

    opciones_desayuno = {o["id"] for o in datos["opcion_desayuno"]}
    for miembro_id, opcion_id in seleccion_desayuno.items():
        if miembro_id in ids and opcion_id in opciones_desayuno:
            datos["desayuno"].append({"miembro_id": miembro_id, "fecha": hoy.isoformat(), "opcion_id": opcion_id})

    opciones_cena = {o["id"] for o in datos["opcion_cena"]}
    plan = local.get("familyHub_dinner_plan") or {}
    if isinstance(plan, dict):
        for dia, opcion_id in plan.items():
            if dia in _DIAS and opcion_id in opciones_cena:
                datos["cena"].append({"fecha": (lunes + timedelta(days=_DIAS.index(dia))).isoformat(), "opcion_id": opcion_id})

    meta = {}
    antigua = local.get("familyHub_dashboard_layout")
    if isinstance(antigua, dict):
        visibles = antigua.get("visible") or {}
        meta["disposicion"] = json.dumps(normalizar_disposicion({
            "columnas": antigua.get("columns"),
            "visibles": {_SECCION[k]: v for k, v in visibles.items() if k in _SECCION} if isinstance(visibles, dict) else {},
            "orden": [_SECCION[s] for s in (antigua.get("order") or []) if s in _SECCION],
        }))

    return {
        "formato": FORMATO, "version_formato": VERSION_FORMATO, "version_esquema": 1,
        "exportado": creado, "meta": meta, "datos": datos,
    }
