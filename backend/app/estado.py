"""Lectura del estado completo que pinta el panel (una sola petición por refresco)."""
from __future__ import annotations

import sqlite3
from datetime import date, timedelta

from . import agenda_ics, auth, config, familystars, reglas, reloj, turnos
from .db import revision


def _bool(fila: dict, *claves: str) -> dict:
    for clave in claves:
        fila[clave] = bool(fila[clave])
    return fila


def estado(conn: sqlite3.Connection, semana: date | None = None, adulto: bool = False) -> dict:
    hoy = reloj.hoy()
    manana = hoy + timedelta(days=1)
    lunes = reloj.lunes_de(semana or hoy)
    domingo = lunes + timedelta(days=6)
    saldos = reglas.saldos(conn)

    miembros = []
    for fila in conn.execute("SELECT * FROM miembro WHERE activo = 1 ORDER BY orden, nombre"):
        m = _bool(dict(fila), "rutinas", "desayuno", "activo")
        m["puntos"] = saldos.get(m["id"], 0)
        miembros.append(m)

    tareas = []
    for fila in conn.execute("SELECT * FROM tarea WHERE activa = 1 ORDER BY orden, titulo"):
        t = _bool(dict(fila), "recurrente", "activa")
        hecha = reglas.hecha_vigente(conn, fila, hoy)
        t["hecha"] = hecha is not None
        t["hecha_fecha"] = hecha["fecha"] if hecha else None
        tareas.append(t)

    recompensas = []
    for fila in conn.execute("SELECT * FROM recompensa WHERE activa = 1 ORDER BY orden, titulo"):
        r = _bool(dict(fila), "activa")
        r["usos"] = {m["id"]: reglas.usos_en_periodo(conn, fila, m["id"], hoy) for m in miembros} if fila["periodo"] else {}
        recompensas.append(r)

    eventos = [
        dict(f)
        for f in conn.execute(
            "SELECT * FROM evento WHERE fecha BETWEEN ? AND ? ORDER BY fecha, COALESCE(hora_inicio, '00:00'), titulo",
            (lunes.isoformat(), domingo.isoformat()),
        )
    ]
    eventos = agenda_ics.mezclar(eventos, lunes, domingo)
    opciones_desayuno = [_bool(dict(f), "por_defecto") for f in conn.execute("SELECT * FROM opcion_desayuno ORDER BY orden")]
    desayunos = {
        f["miembro_id"]: f["opcion_id"]
        for f in conn.execute("SELECT miembro_id, opcion_id FROM desayuno WHERE fecha = ?", (hoy.isoformat(),))
    }
    desayunos_manana = {
        f["miembro_id"]: f["opcion_id"]
        for f in conn.execute("SELECT miembro_id, opcion_id FROM desayuno WHERE fecha = ?", (manana.isoformat(),))
    }
    opciones_cena = [dict(f) for f in conn.execute("SELECT * FROM opcion_cena ORDER BY orden")]
    cenas = {
        f["fecha"]: f["opcion_id"]
        for f in conn.execute("SELECT fecha, opcion_id FROM cena WHERE fecha BETWEEN ? AND ?", (lunes.isoformat(), domingo.isoformat()))
    }
    comidas = {
        f["fecha"]: f["opcion_id"]
        for f in conn.execute("SELECT fecha, opcion_id FROM comida WHERE fecha BETWEEN ? AND ?", (lunes.isoformat(), domingo.isoformat()))
    }
    return {
        "hoy": hoy.isoformat(),
        "manana": manana.isoformat(),
        "ahora": reloj.ahora().isoformat(timespec="minutes"),
        "zona": str(config.zona()),
        "semana": {"desde": lunes.isoformat(), "hasta": domingo.isoformat()},
        "revision": revision(conn),
        "pin_configurado": auth.pin_configurado(conn),
        "pin_inicial": auth.pin_es_inicial(conn),
        "adulto": adulto,
        "google_client_id": config.google_client_id(),
        "miembros": miembros,
        "tareas": tareas,
        "recompensas": recompensas,
        "eventos": eventos,
        "opciones_desayuno": opciones_desayuno,
        "desayunos": desayunos,
        "desayunos_manana": desayunos_manana,
        "opciones_cena": opciones_cena,
        "cenas": cenas,
        "comidas": comidas,
        "disposicion": reglas.disposicion(conn),
        "modo_dia": reglas.modo_dia(conn),
        "tipo_dia_hoy": reglas.tipo_dia_hoy(conn, hoy),
        "turno_trabajo": turnos.turno_trabajo(),
        "estrellas": familystars.metas(conn),
        "happy_rush": familystars.estado_rush(conn),
    }


def movimientos(conn: sqlite3.Connection, miembro_id: str | None, limite: int) -> list[dict]:
    sql = (
        "SELECT mv.*, mi.nombre AS miembro_nombre FROM movimiento mv JOIN miembro mi ON mi.id = mv.miembro_id"
    )
    args: list = []
    if miembro_id:
        sql += " WHERE mv.miembro_id = ?"
        args.append(miembro_id)
    sql += " ORDER BY mv.id DESC LIMIT ?"
    args.append(max(1, min(limite, 500)))
    return [dict(f) for f in conn.execute(sql, args)]


def canjes(conn: sqlite3.Connection, miembro_id: str | None, limite: int) -> list[dict]:
    sql = "SELECT c.*, mi.nombre AS miembro_nombre FROM canje c JOIN miembro mi ON mi.id = c.miembro_id"
    args: list = []
    if miembro_id:
        sql += " WHERE c.miembro_id = ?"
        args.append(miembro_id)
    sql += " ORDER BY c.id DESC LIMIT ?"
    args.append(max(1, min(limite, 500)))
    return [_bool(dict(f), "anulado") for f in conn.execute(sql, args)]
