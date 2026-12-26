"""Datos iniciales. Solo se cargan cuando la base de datos está vacía (primer arranque).

- ``real``: el hogar de verdad (Pablo, Laura y Álvaro), sin puntos ni historial.
- ``demo``: datos de ejemplo para enseñar la app, con puntos de partida.
- ``vacio``: nada; se configura todo desde el Centro de control.
"""
from __future__ import annotations

import json
import sqlite3

from . import reloj
from .db import escribir_meta, leer_meta

DISPOSICION_INICIAL = {
    "columnas": 2,
    "visibles": {"tareas": True, "agenda": True, "desayuno": True, "cena": True, "recompensas": True},
    "orden": ["tareas", "agenda", "desayuno", "cena", "recompensas"],
}

DESAYUNOS = [
    ("d-pavo-queso", "Tostada de pavo y queso", "🥪", 1),
    ("d-cacahuete-miel", "Tostada de mantequilla de cacahuete y miel", "🍯", 0),
    ("d-cacahuete-mermelada", "Tostada de mantequilla de cacahuete y mermelada", "🥜", 0),
    ("d-cereales", "Cereales", "🥣", 0),
    ("d-batido", "Batido", "🥤", 0),
]

CENAS = [
    ("c-pasta", "Pasta", "🍝"),
    ("c-pizza", "Pizza", "🍕"),
    ("c-pollo", "Pollo", "🍗"),
    ("c-pescado", "Pescado", "🐟"),
    ("c-verduras", "Verduras", "🥦"),
    ("c-sopa", "Sopa", "🥣"),
    ("c-tortilla", "Tortilla", "🍳"),
    ("c-sobras", "Sobras", "🍲"),
]

RECOMPENSAS = [
    # id, titulo, icono, coste, limite, periodo
    ("r-pantalla", "30 min extra de tablet/consola", "🎮", 50, 1, "dia"),
    ("r-cena-viernes", "Elegir la cena del viernes", "🍕", 80, 1, "semana"),
    ("r-peli", "Noche de peli y palomitas", "🍿", 100, 1, "semana"),
    ("r-helado", "Helado especial el finde", "🍦", 60, None, None),
]

TAREAS_NINO = [
    # sufijo, titulo, franja, puntos
    ("cama", "Hacer la cama", "manana", 10),
    ("dientes-m", "Lavarse los dientes", "manana", 5),
    ("vestirse", "Vestirse y peinarse", "manana", 5),
    ("deberes", "Deberes del cole", "tarde", 20),
    ("recoger", "Recoger la habitación", "tarde", 15),
    ("mochila", "Preparar la mochila para mañana", "noche", 10),
    ("dientes-n", "Lavarse los dientes antes de dormir", "noche", 5),
]

# Tareas que solo tocan en días de cole (tipo_dia = «cole»).
TAREAS_ESCOLARES = ("deberes", "mochila")


def _miembro(conn: sqlite3.Connection, id_: str, nombre: str, avatar: str, color: str, rol: str, orden: int) -> None:
    nino = rol == "nino"
    conn.execute(
        "INSERT INTO miembro (id, nombre, avatar, color, rol, rutinas, desayuno, orden, activo, creado)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)",
        (id_, nombre, avatar, color, rol, int(nino), int(nino), orden, reloj.ahora_utc_iso()),
    )


def _comunes(conn: sqlite3.Connection) -> None:
    creado = reloj.ahora_utc_iso()
    for orden, (id_, etiqueta, icono, defecto) in enumerate(DESAYUNOS):
        conn.execute(
            "INSERT INTO opcion_desayuno (id, etiqueta, icono, por_defecto, orden) VALUES (?, ?, ?, ?, ?)",
            (id_, etiqueta, icono, defecto, orden),
        )
    for orden, (id_, etiqueta, icono) in enumerate(CENAS):
        conn.execute("INSERT INTO opcion_cena (id, etiqueta, icono, orden) VALUES (?, ?, ?, ?)", (id_, etiqueta, icono, orden))
    for orden, (id_, titulo, icono, coste, limite, periodo) in enumerate(RECOMPENSAS):
        conn.execute(
            "INSERT INTO recompensa (id, titulo, icono, coste, limite, periodo, orden, activa, creado)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)",
            (id_, titulo, icono, coste, limite, periodo, orden, creado),
        )
    escribir_meta(conn, "disposicion", json.dumps(DISPOSICION_INICIAL))


def _tareas(conn: sqlite3.Connection, miembro_id: str) -> None:
    creado = reloj.ahora_utc_iso()
    for orden, (sufijo, titulo, franja, puntos) in enumerate(TAREAS_NINO):
        conn.execute(
            "INSERT INTO tarea (id, titulo, miembro_id, franja, puntos, recurrente, orden, activa, creado, tipo_dia)"
            " VALUES (?, ?, ?, ?, ?, 1, ?, 1, ?, ?)",
            (
                f"t-{miembro_id}-{sufijo}", titulo, miembro_id, franja, puntos, orden, creado,
                "cole" if sufijo in TAREAS_ESCOLARES else "todos",
            ),
        )


def cargar_real(conn: sqlite3.Connection) -> None:
    _miembro(conn, "pablo", "Pablo", "👨🏻", "bg-blue-500", "adulto", 0)
    _miembro(conn, "laura", "Laura", "👧🏻", "bg-purple-500", "nino", 1)
    _miembro(conn, "alvaro", "Álvaro", "👦🏻", "bg-amber-500", "nino", 2)
    _comunes(conn)
    _tareas(conn, "laura")
    _tareas(conn, "alvaro")


def cargar_demo(conn: sqlite3.Connection) -> None:
    _miembro(conn, "papa", "Papá", "👨🏻", "bg-blue-500", "adulto", 0)
    _miembro(conn, "mama", "Mamá", "👩🏻", "bg-emerald-500", "adulto", 1)
    _miembro(conn, "nina", "Lucía", "👧🏻", "bg-purple-500", "nino", 2)
    _miembro(conn, "nino", "Hugo", "👦🏻", "bg-amber-500", "nino", 3)
    _comunes(conn)
    _tareas(conn, "nina")
    _tareas(conn, "nino")
    creado = reloj.ahora_utc_iso()
    hoy = reloj.hoy().isoformat()
    conn.execute(
        "INSERT INTO tarea (id, titulo, miembro_id, franja, puntos, recurrente, orden, activa, creado)"
        " VALUES ('t-papa-lavavajillas', 'Poner el lavavajillas', 'papa', 'noche', 15, 1, 0, 1, ?)",
        (creado,),
    )
    for miembro_id, puntos in (("nina", 85), ("nino", 60)):
        conn.execute(
            "INSERT INTO movimiento (miembro_id, puntos, tipo, nota, fecha, creado) VALUES (?, ?, 'importacion', ?, ?, ?)",
            (miembro_id, puntos, "Puntos de demostración", hoy, creado),
        )
    for id_, titulo, miembro_id, inicio, fin in (
        ("e-natacion", "Natación", "nina", "17:30", "18:30"),
        ("e-futbol", "Entrenamiento de fútbol", "nino", "18:00", "19:15"),
    ):
        conn.execute(
            "INSERT INTO evento (id, titulo, miembro_id, fecha, hora_inicio, hora_fin, creado) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (id_, titulo, miembro_id, hoy, inicio, fin, creado),
        )


# Almuerzos de cole de ejemplo (editables y borrables desde «Platos e ingredientes»).
ALMUERZOS_BASE = [
    # id, etiqueta, icono, ingredientes [(nombre, cantidad, categoria)]
    ("a-fruta", "Fruta variada", "🍎", [("Plátano", "2", "frutas_verduras"), ("Manzana", "2", "frutas_verduras"), ("Mandarina", "2", "frutas_verduras")]),
    ("a-bocadillo-pavo", "Bocadillo de pavo y queso", "🥖", [("Pan de bocadillo", "2", "panaderia"), ("Pechuga de pavo", "", "carne_pescado"), ("Queso en lonchas", "", "lacteos_huevos")]),
    ("a-yogur-galletas", "Yogur bebible y galletas", "🥛", [("Yogur bebible", "2", "lacteos_huevos"), ("Galletas", "", "despensa")]),
    ("a-manzana-frutos-secos", "Manzana y frutos secos", "🥜", [("Manzana", "2", "frutas_verduras"), ("Frutos secos", "", "despensa")]),
    ("a-sandwich-cacahuete", "Sándwich de mantequilla de cacahuete", "🥪", [("Pan de molde", "", "panaderia"), ("Mantequilla de cacahuete", "", "despensa")]),
]

# Platos de la semilla que son rápidos (solo se marcan si siguen con su id original).
PLATOS_RAPIDOS_SEMILLA = ("c-tortilla", "c-sopa", "c-pizza", "c-sobras")


def _hay_almuerzo(conn: sqlite3.Connection) -> bool:
    for (tipos,) in conn.execute("SELECT tipos FROM opcion_cena"):
        try:
            if "almuerzo" in json.loads(tipos or "[]"):
                return True
        except (ValueError, TypeError):
            continue
    return False


def asegurar_almuerzos_base(conn: sqlite3.Connection) -> int:
    """Si el catálogo no tiene ningún plato de almuerzo, añade los 5 almuerzos de cole de ejemplo. Devuelve cuántos añadió."""
    if "tipos" not in {f[1] for f in conn.execute("PRAGMA table_info(opcion_cena)")}:
        return 0
    if _hay_almuerzo(conn):
        return 0
    orden = conn.execute("SELECT COALESCE(MAX(orden), -1) + 1 FROM opcion_cena").fetchone()[0]
    n = 0
    for id_, etiqueta, icono, ingredientes in ALMUERZOS_BASE:
        if conn.execute("SELECT 1 FROM opcion_cena WHERE id = ? OR lower(trim(etiqueta)) = lower(?)", (id_, etiqueta)).fetchone():
            continue
        conn.execute(
            "INSERT INTO opcion_cena (id, etiqueta, icono, orden, categoria, ingredientes, tipos, rapido)"
            " VALUES (?, ?, ?, ?, 'otros', ?, '[\"almuerzo\"]', 1)",
            (id_, etiqueta, icono, orden + n, json.dumps(
                [{"nombre": nom, "cantidad": cant, "categoria": cat} for nom, cant, cat in ingredientes], ensure_ascii=False)),
        )
        n += 1
    return n


def marcar_platos_rapidos(conn: sqlite3.Connection) -> int:
    """Marca como rápidos los platos de la semilla Tortilla, Sopa, Pizza y Sobras (por id, sin tocar platos propios)."""
    if "rapido" not in {f[1] for f in conn.execute("PRAGMA table_info(opcion_cena)")}:
        return 0
    marcas = ", ".join("?" for _ in PLATOS_RAPIDOS_SEMILLA)
    return conn.execute(
        f"UPDATE opcion_cena SET rapido = 1 WHERE rapido = 0 AND id IN ({marcas})", PLATOS_RAPIDOS_SEMILLA
    ).rowcount


def sembrar_si_vacia(conn: sqlite3.Connection, modo: str) -> bool:
    """Carga la semilla solo una vez, en una base de datos nueva. Devuelve True si cargó algo."""
    if leer_meta(conn, "semilla") is not None:
        from .familystars import asegurar_iniciales

        asegurar_iniciales(conn)
        return False
    hay_datos = conn.execute("SELECT 1 FROM miembro LIMIT 1").fetchone()
    if not hay_datos:
        if modo == "demo":
            cargar_demo(conn)
        elif modo == "vacio":
            escribir_meta(conn, "disposicion", json.dumps(DISPOSICION_INICIAL))
        else:
            modo = "real"
            cargar_real(conn)
    if not hay_datos and modo != "vacio":
        marcar_platos_rapidos(conn)
        asegurar_almuerzos_base(conn)
    escribir_meta(conn, "semilla", modo if not hay_datos else "existente")
    from .familystars import asegurar_iniciales

    asegurar_iniciales(conn)  # metas de estrellas de ejemplo y tareas del Happy Rush
    return not hay_datos
