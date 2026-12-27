"""Base de datos SQLite: conexión, esquema versionado y migraciones automáticas.

Reglas (ver CONTRIBUTING.md):
- El esquema se versiona con ``PRAGMA user_version``.
- Cada cambio de esquema es una función nueva al final de ``MIGRACIONES``: idempotente y sin perder datos.
- Los movimientos de puntos son de solo añadir: hay triggers que impiden modificarlos o borrarlos
  (salvo durante una restauración completa desde una copia JSON).
"""
from __future__ import annotations

import os
import sqlite3
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path

from . import config


def conectar(ruta: str | None = None) -> sqlite3.Connection:
    ruta = ruta or config.db_path()
    if ruta != ":memory:":
        Path(ruta).parent.mkdir(parents=True, exist_ok=True)
    # check_same_thread=False: FastAPI abre la conexión (dependencia) y la usa (endpoint) en hilos distintos;
    # cada petición tiene su propia conexión, nunca se comparte entre peticiones.
    conn = sqlite3.connect(ruta, timeout=10, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 10000")
    if ruta != ":memory:":
        conn.execute("PRAGMA journal_mode = WAL")
    return conn


@contextmanager
def transaccion(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    else:
        conn.execute("COMMIT")


# --------------------------------------------------------------------------- migraciones

def ejecutar_script(conn: sqlite3.Connection, sql: str) -> None:
    """Como ``executescript`` pero sin hacer COMMIT implícito (así la migración entera es atómica)."""
    pendiente = ""
    for linea in sql.splitlines(keepends=True):
        pendiente += linea
        if sqlite3.complete_statement(pendiente):
            if pendiente.strip():
                conn.execute(pendiente)
            pendiente = ""
    if pendiente.strip():
        raise ValueError("SQL incompleto en la migración")


def _m1_inicial(conn: sqlite3.Connection) -> None:
    ejecutar_script(conn, 
        """
        CREATE TABLE IF NOT EXISTS meta (
            clave TEXT PRIMARY KEY,
            valor TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS miembro (
            id TEXT PRIMARY KEY,
            nombre TEXT NOT NULL CHECK (length(trim(nombre)) > 0),
            avatar TEXT NOT NULL DEFAULT '🙂',
            color TEXT NOT NULL DEFAULT 'bg-blue-500',
            rol TEXT NOT NULL DEFAULT 'nino' CHECK (rol IN ('adulto', 'nino')),
            rutinas INTEGER NOT NULL DEFAULT 1 CHECK (rutinas IN (0, 1)),
            desayuno INTEGER NOT NULL DEFAULT 1 CHECK (desayuno IN (0, 1)),
            orden INTEGER NOT NULL DEFAULT 0,
            activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
            creado TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tarea (
            id TEXT PRIMARY KEY,
            titulo TEXT NOT NULL CHECK (length(trim(titulo)) > 0),
            miembro_id TEXT NOT NULL REFERENCES miembro(id),
            franja TEXT NOT NULL CHECK (franja IN ('manana', 'tarde', 'noche')),
            puntos INTEGER NOT NULL DEFAULT 0 CHECK (puntos >= 0),
            recurrente INTEGER NOT NULL DEFAULT 1 CHECK (recurrente IN (0, 1)),
            orden INTEGER NOT NULL DEFAULT 0,
            activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
            creado TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS movimiento (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            miembro_id TEXT NOT NULL REFERENCES miembro(id),
            puntos INTEGER NOT NULL,
            tipo TEXT NOT NULL CHECK (tipo IN ('tarea', 'deshacer', 'canje', 'anulacion_canje', 'ajuste', 'importacion')),
            ref TEXT,
            nota TEXT,
            fecha TEXT NOT NULL,
            creado TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_movimiento_miembro ON movimiento(miembro_id, id);

        CREATE TABLE IF NOT EXISTS tarea_hecha (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tarea_id TEXT NOT NULL REFERENCES tarea(id),
            miembro_id TEXT NOT NULL REFERENCES miembro(id),
            fecha TEXT NOT NULL,
            puntos INTEGER NOT NULL DEFAULT 0,
            movimiento_id INTEGER REFERENCES movimiento(id),
            creado TEXT NOT NULL,
            UNIQUE (tarea_id, fecha)
        );

        CREATE TABLE IF NOT EXISTS recompensa (
            id TEXT PRIMARY KEY,
            titulo TEXT NOT NULL CHECK (length(trim(titulo)) > 0),
            icono TEXT NOT NULL DEFAULT '🎁',
            coste INTEGER NOT NULL CHECK (coste >= 0),
            limite INTEGER CHECK (limite IS NULL OR limite > 0),
            periodo TEXT CHECK (periodo IS NULL OR periodo IN ('dia', 'semana', 'mes')),
            orden INTEGER NOT NULL DEFAULT 0,
            activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
            creado TEXT NOT NULL,
            CHECK ((limite IS NULL) = (periodo IS NULL))
        );

        CREATE TABLE IF NOT EXISTS canje (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recompensa_id TEXT NOT NULL REFERENCES recompensa(id),
            miembro_id TEXT NOT NULL REFERENCES miembro(id),
            titulo TEXT NOT NULL,
            coste INTEGER NOT NULL,
            movimiento_id INTEGER NOT NULL REFERENCES movimiento(id),
            anulado INTEGER NOT NULL DEFAULT 0 CHECK (anulado IN (0, 1)),
            fecha TEXT NOT NULL,
            creado TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_canje_recompensa ON canje(recompensa_id, miembro_id, fecha);

        CREATE TABLE IF NOT EXISTS evento (
            id TEXT PRIMARY KEY,
            titulo TEXT NOT NULL CHECK (length(trim(titulo)) > 0),
            miembro_id TEXT REFERENCES miembro(id),
            fecha TEXT NOT NULL CHECK (fecha GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
            hora_inicio TEXT,
            hora_fin TEXT,
            nota TEXT,
            creado TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_evento_fecha ON evento(fecha);

        CREATE TABLE IF NOT EXISTS opcion_desayuno (
            id TEXT PRIMARY KEY,
            etiqueta TEXT NOT NULL CHECK (length(trim(etiqueta)) > 0),
            icono TEXT NOT NULL DEFAULT '🍽️',
            por_defecto INTEGER NOT NULL DEFAULT 0 CHECK (por_defecto IN (0, 1)),
            orden INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS desayuno (
            miembro_id TEXT NOT NULL REFERENCES miembro(id),
            fecha TEXT NOT NULL,
            opcion_id TEXT NOT NULL REFERENCES opcion_desayuno(id) ON DELETE CASCADE,
            PRIMARY KEY (miembro_id, fecha)
        );

        CREATE TABLE IF NOT EXISTS opcion_cena (
            id TEXT PRIMARY KEY,
            etiqueta TEXT NOT NULL CHECK (length(trim(etiqueta)) > 0),
            icono TEXT NOT NULL DEFAULT '🍽️',
            orden INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS cena (
            fecha TEXT PRIMARY KEY,
            opcion_id TEXT NOT NULL REFERENCES opcion_cena(id) ON DELETE CASCADE
        );

        -- Movimientos de puntos: solo añadir.
        CREATE TRIGGER IF NOT EXISTS movimiento_sin_modificar
        BEFORE UPDATE ON movimiento
        BEGIN
            SELECT RAISE(ABORT, 'Los movimientos de puntos no se modifican: añade un ajuste');
        END;
        CREATE TRIGGER IF NOT EXISTS movimiento_sin_borrar
        BEFORE DELETE ON movimiento
        WHEN COALESCE((SELECT valor FROM meta WHERE clave = 'restaurando'), '0') <> '1'
        BEGIN
            SELECT RAISE(ABORT, 'Los movimientos de puntos no se borran: añade un ajuste');
        END;
        """
    )


def _columnas_de(conn: sqlite3.Connection, tabla: str) -> set[str]:
    return {f[1] for f in conn.execute(f"PRAGMA table_info({tabla})")}


def _m2_menu_y_compra(conn: sqlite3.Connection) -> None:
    """Planificador de comidas: las «opciones de cena» pasan a ser el catálogo de platos (con ingredientes),
    la tabla `cena` sigue siendo la cena de cada día, y se añaden comidas, platos por persona, quién come
    cada día y la lista de la compra."""
    if "ingredientes" not in _columnas_de(conn, "opcion_cena"):
        conn.execute("ALTER TABLE opcion_cena ADD COLUMN ingredientes TEXT NOT NULL DEFAULT '[]'")
    if "categoria" not in _columnas_de(conn, "opcion_cena"):
        conn.execute("ALTER TABLE opcion_cena ADD COLUMN categoria TEXT NOT NULL DEFAULT 'otros'")
    ejecutar_script(conn, """
        -- Platos por persona en una comida concreta (p. ej. Laura: tortilla). Si no hay filas, comen todos el plato del día.
        CREATE TABLE IF NOT EXISTS comida_persona (
            fecha TEXT NOT NULL,
            momento TEXT NOT NULL CHECK (momento IN ('comida', 'cena')),
            miembro_id TEXT NOT NULL REFERENCES miembro(id),
            opcion_id TEXT NOT NULL REFERENCES opcion_cena(id) ON DELETE CASCADE,
            PRIMARY KEY (fecha, momento, miembro_id)
        );

        -- Quién come en casa ese día (según turnos/guardias). Sin fila = come en casa.
        CREATE TABLE IF NOT EXISTS presencia (
            fecha TEXT NOT NULL,
            miembro_id TEXT NOT NULL REFERENCES miembro(id),
            momento TEXT NOT NULL CHECK (momento IN ('comida', 'cena')),
            en_casa INTEGER NOT NULL DEFAULT 1 CHECK (en_casa IN (0, 1)),
            PRIMARY KEY (fecha, miembro_id, momento)
        );

        CREATE TABLE IF NOT EXISTS comida (
            fecha TEXT PRIMARY KEY,
            opcion_id TEXT NOT NULL REFERENCES opcion_cena(id) ON DELETE CASCADE
        );

        -- Artículos añadidos a mano a la lista de la compra.
        CREATE TABLE IF NOT EXISTS compra_manual (
            id TEXT PRIMARY KEY,
            nombre TEXT NOT NULL CHECK (length(trim(nombre)) > 0),
            cantidad TEXT NOT NULL DEFAULT '',
            categoria TEXT NOT NULL DEFAULT 'otros',
            comprado INTEGER NOT NULL DEFAULT 0,
            creado TEXT NOT NULL
        );

        -- Artículos que salen del menú y se han marcado como comprados (o quitados) para una semana concreta.
        CREATE TABLE IF NOT EXISTS compra_estado (
            semana TEXT NOT NULL,
            clave TEXT NOT NULL,
            comprado INTEGER NOT NULL DEFAULT 0,
            quitado INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (semana, clave)
        );
    """)


def _m3_tipo_dia(conn: sqlite3.Connection) -> None:
    """Rutinas por tipo de día: cada tarea aplica «siempre» (todos), solo en «días de cole» (cole)
    o solo en «finde y festivos» (descanso). Las tareas escolares estándar pasan a «cole»."""
    if "tipo_dia" not in _columnas_de(conn, "tarea"):
        conn.execute(
            "ALTER TABLE tarea ADD COLUMN tipo_dia TEXT NOT NULL DEFAULT 'todos'"
            " CHECK (tipo_dia IN ('todos', 'cole', 'descanso'))"
        )
    marcar_tareas_escolares(conn)


def marcar_tareas_escolares(conn: sqlite3.Connection) -> int:
    """Marca como «cole» los deberes y la mochila (por id de la semilla o por título). Devuelve cuántas cambió."""
    return conn.execute(
        """
        UPDATE tarea SET tipo_dia = 'cole'
        WHERE tipo_dia = 'todos' AND (
            id LIKE '%-deberes' OR id LIKE '%-mochila'
            OR lower(titulo) LIKE '%deberes del cole%'
            OR lower(titulo) LIKE '%preparar la mochila%'
        )
        """
    ).rowcount


def _recrear_con_almuerzo(conn: sqlite3.Connection, tabla: str) -> None:
    """SQLite no permite cambiar un CHECK: se recrea la tabla admitiendo momento «almuerzo» y se copian los datos."""
    sql = conn.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", (tabla,)).fetchone()
    if not sql or "'almuerzo'" in sql[0]:
        return
    if tabla == "comida_persona":
        nuevo = """
        CREATE TABLE comida_persona_nueva (
            fecha TEXT NOT NULL,
            momento TEXT NOT NULL CHECK (momento IN ('almuerzo', 'comida', 'cena')),
            miembro_id TEXT NOT NULL REFERENCES miembro(id),
            opcion_id TEXT NOT NULL REFERENCES opcion_cena(id) ON DELETE CASCADE,
            PRIMARY KEY (fecha, momento, miembro_id)
        )"""
        columnas = "fecha, momento, miembro_id, opcion_id"
    elif tabla == "presencia":
        nuevo = """
        CREATE TABLE presencia_nueva (
            fecha TEXT NOT NULL,
            miembro_id TEXT NOT NULL REFERENCES miembro(id),
            momento TEXT NOT NULL CHECK (momento IN ('almuerzo', 'comida', 'cena')),
            en_casa INTEGER NOT NULL DEFAULT 1 CHECK (en_casa IN (0, 1)),
            PRIMARY KEY (fecha, miembro_id, momento)
        )"""
        columnas = "fecha, miembro_id, momento, en_casa"
    else:
        raise ValueError(tabla)
    conn.execute(nuevo)
    conn.execute(f"INSERT INTO {tabla}_nueva ({columnas}) SELECT {columnas} FROM {tabla}")
    antes = conn.execute(f"SELECT COUNT(*) FROM {tabla}").fetchone()[0]
    despues = conn.execute(f"SELECT COUNT(*) FROM {tabla}_nueva").fetchone()[0]
    if antes != despues:
        raise RuntimeError(f"La migración 4 no copió todas las filas de {tabla}")
    conn.execute(f"DROP TABLE {tabla}")
    conn.execute(f"ALTER TABLE {tabla}_nueva RENAME TO {tabla}")


def _m4_almuerzos_y_catalogo(conn: sqlite3.Connection) -> None:
    """Almuerzos de cole: nueva tabla `almuerzo` (plato de cada día), `comida_persona` y `presencia` admiten
    momento «almuerzo», y el catálogo de platos gana `tipos` (almuerzo/comida/cena) y `rapido`
    (plato rápido para días de turno largo o guardia). Añade 5 almuerzos de cole de ejemplo si no hay ninguno."""
    from .semilla import asegurar_almuerzos_base, marcar_platos_rapidos

    columnas = _columnas_de(conn, "opcion_cena")
    if "tipos" not in columnas:
        conn.execute("ALTER TABLE opcion_cena ADD COLUMN tipos TEXT NOT NULL DEFAULT '[\"comida\",\"cena\"]'")
    if "rapido" not in columnas:
        conn.execute("ALTER TABLE opcion_cena ADD COLUMN rapido INTEGER NOT NULL DEFAULT 0")
    conn.execute("""
        CREATE TABLE IF NOT EXISTS almuerzo (
            fecha TEXT PRIMARY KEY,
            opcion_id TEXT NOT NULL REFERENCES opcion_cena(id) ON DELETE CASCADE
        )
    """)
    _recrear_con_almuerzo(conn, "comida_persona")
    _recrear_con_almuerzo(conn, "presencia")
    marcar_platos_rapidos(conn)
    asegurar_almuerzos_base(conn)


def _m5_familystars(conn: sqlite3.Connection) -> None:
    """FamilyStars: meta de estrellas canjeable por niño (enlace a una recompensa propia) y Happy Rush.
    Solo añade tablas; los puntos siguen viviendo únicamente en `movimiento`."""
    from .familystars import asegurar_iniciales, crear_tablas

    crear_tablas(conn)
    asegurar_iniciales(conn)


MIGRACIONES: list[Callable[[sqlite3.Connection], None]] = [
    _m1_inicial,
    _m2_menu_y_compra,
    _m3_tipo_dia,
    _m4_almuerzos_y_catalogo,
    _m5_familystars,
]


def version_esquema() -> int:
    return len(MIGRACIONES)


def migrar(conn: sqlite3.Connection) -> int:
    """Aplica las migraciones pendientes. Devuelve la versión final. Se puede llamar las veces que haga falta."""
    actual = conn.execute("PRAGMA user_version").fetchone()[0]
    for numero, migracion in enumerate(MIGRACIONES, start=1):
        if numero <= actual:
            continue
        with transaccion(conn):
            migracion(conn)
            conn.execute(f"PRAGMA user_version = {numero}")
    return conn.execute("PRAGMA user_version").fetchone()[0]


# --------------------------------------------------------------------------- meta

def leer_meta(conn: sqlite3.Connection, clave: str, defecto: str | None = None) -> str | None:
    fila = conn.execute("SELECT valor FROM meta WHERE clave = ?", (clave,)).fetchone()
    return fila[0] if fila else defecto


def escribir_meta(conn: sqlite3.Connection, clave: str, valor: str) -> None:
    conn.execute(
        "INSERT INTO meta (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor",
        (clave, valor),
    )


def revision(conn: sqlite3.Connection) -> int:
    return int(leer_meta(conn, "revision", "0") or 0)


def subir_revision(conn: sqlite3.Connection) -> int:
    """Cada escritura sube la revisión; los dispositivos la consultan para refrescarse."""
    nueva = revision(conn) + 1
    escribir_meta(conn, "revision", str(nueva))
    return nueva


def ruta_absoluta(ruta: str) -> str:
    return os.path.abspath(ruta)
