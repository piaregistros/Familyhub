"""FamilyStars (Fase 0): meta de estrellas canjeable por niño y Happy Rush de 10 minutos.

- Las estrellas son los puntos de siempre: el saldo de cada niño es la suma de su libro ``movimiento``.
  No hay tablas de puntos nuevas.
- La meta/canjeable de cada niño es una ``recompensa`` propia (texto y coste editables por adultos);
  ``estrella_meta`` solo enlaza niño → recompensa. Canjear usa ``reglas.canjear`` (descuenta solo de ese
  niño con un movimiento «canje» y deja registro en ``canje``).
- Happy Rush: tareas por persona editables, sesión con hora de inicio guardada en el servidor y premio de
  +1 ★ a cada niño como mucho una vez por comida (fecha + comida/cena), registrado en ``happy_rush_premio``.
"""
from __future__ import annotations

import sqlite3
from datetime import datetime, timezone

from . import reloj
from .reglas import ErrorRegla, _texto, anotar, canjear, editar_recompensa, miembro, saldo, subir_revision

META_INICIAL = 30
PLAN_INICIAL = "Eliges el plan del finde"
DURACION_RUSH_S = 10 * 60
HORA_CAMBIO_CENA = 17  # antes de las 17:00 (hora de casa) el bloque es «comida»; desde las 17:00, «cena».

# clave, nombre, tarea por defecto
PERSONAS_RUSH = [
    ("laura", "Laura", "Recoger la mesa"),
    ("alvaro", "Álvaro", "Recoger el suelo"),
    ("pablo", "Pablo", "Cocina"),
    ("estefi", "Estefi", "Cocina"),
]


def _normalizar(nombre: str) -> str:
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFD", nombre or "") if unicodedata.category(c) != "Mn").strip().lower()


# --------------------------------------------------------------------------- esquema y datos iniciales

def crear_tablas(conn: sqlite3.Connection) -> None:
    from .db import ejecutar_script

    ejecutar_script(conn, """
        CREATE TABLE IF NOT EXISTS estrella_meta (
            miembro_id TEXT PRIMARY KEY REFERENCES miembro(id),
            recompensa_id TEXT NOT NULL REFERENCES recompensa(id)
        );
        CREATE TABLE IF NOT EXISTS happy_rush_persona (
            clave TEXT PRIMARY KEY,
            nombre TEXT NOT NULL,
            tarea TEXT NOT NULL,
            orden INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS happy_rush_sesion (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            fecha TEXT NOT NULL,
            bloque TEXT NOT NULL CHECK (bloque IN ('comida', 'cena')),
            inicio TEXT NOT NULL,
            estado TEXT NOT NULL CHECK (estado IN ('en_curso', 'completado', 'cancelado', 'expirado')),
            premiado INTEGER NOT NULL DEFAULT 0 CHECK (premiado IN (0, 1)),
            terminado TEXT
        );
        CREATE TABLE IF NOT EXISTS happy_rush_premio (
            fecha TEXT NOT NULL,
            bloque TEXT NOT NULL CHECK (bloque IN ('comida', 'cena')),
            creado TEXT NOT NULL,
            PRIMARY KEY (fecha, bloque)
        );
    """)


def asegurar_iniciales(conn: sqlite3.Connection) -> None:
    """Crea la meta de ejemplo de cada niño que aún no tenga una y las 4 personas del Happy Rush si faltan.
    Idempotente: nunca pisa lo que un adulto haya editado."""
    tablas = {f[0] for f in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    if "estrella_meta" not in tablas:
        return
    creado = reloj.ahora_utc_iso()
    for m in conn.execute("SELECT id FROM miembro WHERE rol = 'nino' AND activo = 1").fetchall():
        if conn.execute("SELECT 1 FROM estrella_meta WHERE miembro_id = ?", (m["id"],)).fetchone():
            continue
        rid = f"r-meta-{m['id']}"
        if not conn.execute("SELECT 1 FROM recompensa WHERE id = ?", (rid,)).fetchone():
            orden = conn.execute("SELECT COALESCE(MAX(orden), -1) + 1 FROM recompensa").fetchone()[0]
            conn.execute(
                "INSERT INTO recompensa (id, titulo, icono, coste, limite, periodo, orden, activa, creado)"
                " VALUES (?, ?, '⭐', ?, NULL, NULL, ?, 1, ?)",
                (rid, PLAN_INICIAL, META_INICIAL, orden, creado),
            )
        conn.execute("INSERT INTO estrella_meta (miembro_id, recompensa_id) VALUES (?, ?)", (m["id"], rid))
    for orden, (clave, nombre, tarea) in enumerate(PERSONAS_RUSH):
        conn.execute(
            "INSERT OR IGNORE INTO happy_rush_persona (clave, nombre, tarea, orden) VALUES (?, ?, ?, ?)",
            (clave, nombre, tarea, orden),
        )



# --------------------------------------------------------------------------- metas por niño

def metas(conn: sqlite3.Connection) -> list[dict]:
    """Meta y progreso de cada niño activo (estrellas separadas: cada uno su saldo)."""
    salida = []
    for m in conn.execute("SELECT id, nombre FROM miembro WHERE rol = 'nino' AND activo = 1 ORDER BY orden, nombre"):
        fila = conn.execute(
            "SELECT r.id, r.titulo, r.coste FROM estrella_meta e JOIN recompensa r ON r.id = e.recompensa_id"
            " WHERE e.miembro_id = ?", (m["id"],)
        ).fetchone()
        if not fila:
            continue
        estrellas = saldo(conn, m["id"])
        coste = int(fila["coste"])
        salida.append({
            "miembro_id": m["id"],
            "nombre": m["nombre"],
            "estrellas": estrellas,
            "recompensa_id": fila["id"],
            "plan": fila["titulo"],
            "meta": coste,
            "faltan": max(0, coste - estrellas),
            "puede_canjear": estrellas >= coste,
            "progreso": 100 if coste <= 0 else max(0, min(100, round(estrellas * 100 / coste))),
        })
    return salida


def ids_recompensas_meta(conn: sqlite3.Connection) -> set[str]:
    return {f[0] for f in conn.execute("SELECT recompensa_id FROM estrella_meta")}


def editar_meta(conn: sqlite3.Connection, miembro_id: str, datos: dict) -> dict:
    persona = miembro(conn, miembro_id)
    if persona["rol"] != "nino":
        raise ErrorRegla("Las metas de estrellas son de los niños")
    asegurar_iniciales(conn)
    fila = conn.execute("SELECT recompensa_id FROM estrella_meta WHERE miembro_id = ?", (miembro_id,)).fetchone()
    if not fila:
        raise ErrorRegla("Ese niño no tiene meta de estrellas", 404)
    cambios: dict = {}
    if "plan" in datos:
        cambios["titulo"] = _texto(datos.get("plan"), "el plan canjeable", 80)
    if "meta" in datos:
        try:
            meta = int(datos.get("meta"))
        except (TypeError, ValueError):
            raise ErrorRegla("La meta debe ser un número de estrellas") from None
        if not 1 <= meta <= 100000:
            raise ErrorRegla("La meta va de 1 a 100000 estrellas")
        cambios["coste"] = meta
    if not cambios:
        raise ErrorRegla("No hay nada que cambiar")
    # Si la recompensa se desactivó desde Config, se reactiva: la meta del niño sigue existiendo.
    conn.execute("UPDATE recompensa SET activa = 1 WHERE id = ?", (fila["recompensa_id"],))
    editar_recompensa(conn, fila["recompensa_id"], cambios)
    return next(x for x in metas(conn) if x["miembro_id"] == miembro_id)


def canjear_meta(conn: sqlite3.Connection, miembro_id: str) -> dict:
    persona = miembro(conn, miembro_id)
    if persona["rol"] != "nino":
        raise ErrorRegla("Las metas de estrellas son de los niños")
    fila = conn.execute("SELECT recompensa_id FROM estrella_meta WHERE miembro_id = ?", (miembro_id,)).fetchone()
    if not fila:
        raise ErrorRegla("Ese niño no tiene meta de estrellas", 404)
    conn.execute("UPDATE recompensa SET activa = 1 WHERE id = ?", (fila["recompensa_id"],))
    return canjear(conn, fila["recompensa_id"], miembro_id)


# --------------------------------------------------------------------------- Happy Rush

def bloque_actual() -> str:
    return "comida" if reloj.ahora().hour < HORA_CAMBIO_CENA else "cena"


def personas_rush(conn: sqlite3.Connection) -> list[dict]:
    miembros = conn.execute("SELECT id, nombre, rol FROM miembro WHERE activo = 1").fetchall()
    por_nombre = {_normalizar(m["nombre"]): m for m in miembros}
    salida = []
    for p in conn.execute("SELECT * FROM happy_rush_persona ORDER BY orden, clave"):
        m = por_nombre.get(_normalizar(p["nombre"])) or por_nombre.get(p["clave"])
        salida.append({
            "clave": p["clave"],
            "nombre": p["nombre"],
            "tarea": p["tarea"],
            "miembro_id": m["id"] if m else None,
            "rol": m["rol"] if m else ("nino" if p["clave"] in ("laura", "alvaro") else "adulto"),
        })
    return salida


def editar_rush(conn: sqlite3.Connection, datos: dict) -> list[dict]:
    tareas = datos.get("tareas")
    if not isinstance(tareas, dict) or not tareas:
        raise ErrorRegla("Faltan las tareas del Happy Rush")
    claves = {f[0] for f in conn.execute("SELECT clave FROM happy_rush_persona")}
    for clave, tarea in tareas.items():
        if clave not in claves:
            raise ErrorRegla(f"«{clave}» no participa en el Happy Rush", 404)
        conn.execute("UPDATE happy_rush_persona SET tarea = ? WHERE clave = ?",
                     (_texto(tarea, f"la tarea de {clave}", 80), clave))
    subir_revision(conn)
    return personas_rush(conn)


def _utc(texto: str) -> datetime:
    d = datetime.fromisoformat(texto)
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _ahora_utc() -> datetime:
    return reloj.ahora().astimezone(timezone.utc)


def _ninos(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    return conn.execute("SELECT id, nombre FROM miembro WHERE rol = 'nino' AND activo = 1 ORDER BY orden").fetchall()


def estado_rush(conn: sqlite3.Connection) -> dict:
    hoy = reloj.hoy().isoformat()
    bloque = bloque_actual()
    sesion = conn.execute("SELECT * FROM happy_rush_sesion WHERE id = 1").fetchone()
    premiado_bloque = conn.execute(
        "SELECT 1 FROM happy_rush_premio WHERE fecha = ? AND bloque = ?", (hoy, bloque)
    ).fetchone() is not None
    info = {
        "duracion_s": DURACION_RUSH_S,
        "fecha": hoy,
        "bloque": bloque,
        "premiado_bloque": premiado_bloque,
        "personas": personas_rush(conn),
        "estado": "inactivo",
        "restante_s": DURACION_RUSH_S,
        "sesion_bloque": None,
        "premiado": False,
    }
    if not sesion or sesion["fecha"] != hoy:
        return info
    estado = sesion["estado"]
    transcurrido = (_ahora_utc() - _utc(sesion["inicio"])).total_seconds()
    if estado == "en_curso" and transcurrido > DURACION_RUSH_S:
        estado = "expirado"
    if estado == "cancelado":
        return info
    info["estado"] = estado
    info["sesion_bloque"] = sesion["bloque"]
    info["premiado"] = bool(sesion["premiado"])
    info["restante_s"] = max(0, int(DURACION_RUSH_S - transcurrido)) if estado == "en_curso" else 0
    if estado != "en_curso" and sesion["bloque"] != bloque:
        # Una sesión terminada (completada o expirada) de la comida no bloquea la cena.
        info["estado"] = "inactivo"
        info["restante_s"] = DURACION_RUSH_S
    return info


def empezar_rush(conn: sqlite3.Connection) -> dict:
    actual = estado_rush(conn)
    if actual["estado"] == "en_curso":
        raise ErrorRegla("El Happy Rush ya está en marcha", 409)
    ahora = _ahora_utc().isoformat(timespec="seconds")
    conn.execute(
        "INSERT INTO happy_rush_sesion (id, fecha, bloque, inicio, estado, premiado, terminado)"
        " VALUES (1, ?, ?, ?, 'en_curso', 0, NULL)"
        " ON CONFLICT(id) DO UPDATE SET fecha = excluded.fecha, bloque = excluded.bloque, inicio = excluded.inicio,"
        " estado = 'en_curso', premiado = 0, terminado = NULL",
        (reloj.hoy().isoformat(), bloque_actual(), ahora),
    )
    subir_revision(conn)
    return estado_rush(conn)


def completar_rush(conn: sqlite3.Connection) -> dict:
    sesion = conn.execute("SELECT * FROM happy_rush_sesion WHERE id = 1").fetchone()
    if not sesion or sesion["estado"] != "en_curso" or sesion["fecha"] != reloj.hoy().isoformat():
        raise ErrorRegla("No hay ningún Happy Rush en marcha", 409)
    transcurrido = (_ahora_utc() - _utc(sesion["inicio"])).total_seconds()
    ahora = _ahora_utc().isoformat(timespec="seconds")
    if transcurrido > DURACION_RUSH_S:
        # Fuera de tiempo: sin premio, sin castigo ni resta.
        conn.execute("UPDATE happy_rush_sesion SET estado = 'expirado', terminado = ? WHERE id = 1", (ahora,))
        subir_revision(conn)
        return {**estado_rush(conn), "a_tiempo": False, "premiados": []}
    premiados: list[str] = []
    ya = conn.execute(
        "SELECT 1 FROM happy_rush_premio WHERE fecha = ? AND bloque = ?", (sesion["fecha"], sesion["bloque"])
    ).fetchone()
    if not ya:
        conn.execute(
            "INSERT INTO happy_rush_premio (fecha, bloque, creado) VALUES (?, ?, ?)",
            (sesion["fecha"], sesion["bloque"], ahora),
        )
        for n in _ninos(conn):
            anotar(conn, n["id"], 1, "ajuste", ref=f"happy_rush:{sesion['fecha']}:{sesion['bloque']}",
                   nota=f"Happy Rush {sesion['bloque']}")
            premiados.append(n["id"])
    conn.execute(
        "UPDATE happy_rush_sesion SET estado = 'completado', premiado = ?, terminado = ? WHERE id = 1",
        (0 if ya else 1, ahora),
    )
    subir_revision(conn)
    return {**estado_rush(conn), "a_tiempo": True, "premiados": premiados}


def reiniciar_rush(conn: sqlite3.Connection) -> dict:
    """Vuelve a dejar el Happy Rush listo para empezar. Nunca resta estrellas."""
    conn.execute("UPDATE happy_rush_sesion SET estado = 'cancelado', terminado = ? WHERE id = 1", (_ahora_utc().isoformat(timespec="seconds"),))
    subir_revision(conn)
    return estado_rush(conn)


# usados por copias/importación para no dejar a los niños sin meta tras restaurar una copia antigua
def tras_importar(conn: sqlite3.Connection) -> None:
    asegurar_iniciales(conn)


