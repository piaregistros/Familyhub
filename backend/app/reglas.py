"""Reglas del hogar: puntos (libro de movimientos), tareas, recompensas, miembros, menús y agenda.

Todas las funciones reciben una conexión abierta y se llaman dentro de una transacción.
Lanzan ``ErrorRegla`` con un mensaje en español listo para enseñar en pantalla.
"""
from __future__ import annotations

import json
import re
import sqlite3
import uuid
from datetime import date, timedelta

from . import calendario_escolar, reloj
from .db import escribir_meta, leer_meta, subir_revision
from .semilla import DISPOSICION_INICIAL

FRANJAS = ("manana", "tarde", "noche")
TIPOS_DIA_TAREA = ("todos", "cole", "descanso")
MODOS_DIA = ("auto", "cole", "finde", "festivo", "vacaciones")
TIPOS_DIA_HOY = ("cole", "finde", "festivo", "vacaciones")
PERIODOS = ("dia", "semana", "mes")
SECCIONES = ("tareas", "agenda", "desayuno", "cena", "recompensas")
_HORA = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class ErrorRegla(Exception):
    def __init__(self, mensaje: str, estado: int = 400):
        super().__init__(mensaje)
        self.mensaje = mensaje
        self.estado = estado


def nuevo_id(prefijo: str) -> str:
    return f"{prefijo}-{uuid.uuid4().hex[:12]}"


def _fecha(valor: str, campo: str = "fecha") -> date:
    try:
        return date.fromisoformat(valor)
    except (TypeError, ValueError):
        raise ErrorRegla(f"La {campo} debe tener el formato AAAA-MM-DD") from None


def _texto(valor: str | None, campo: str, maximo: int = 120) -> str:
    limpio = (valor or "").strip()
    if not limpio:
        raise ErrorRegla(f"Falta {campo}")
    if len(limpio) > maximo:
        raise ErrorRegla(f"{campo.capitalize()} es demasiado largo (máximo {maximo} caracteres)")
    return limpio


# --------------------------------------------------------------------------- miembros y puntos

def miembro(conn: sqlite3.Connection, miembro_id: str, solo_activos: bool = True) -> sqlite3.Row:
    fila = conn.execute("SELECT * FROM miembro WHERE id = ?", (miembro_id,)).fetchone()
    if not fila or (solo_activos and not fila["activo"]):
        raise ErrorRegla("Ese miembro no existe", 404)
    return fila


def saldo(conn: sqlite3.Connection, miembro_id: str) -> int:
    """El saldo NUNCA se guarda: es la suma de los movimientos."""
    return int(conn.execute("SELECT COALESCE(SUM(puntos), 0) FROM movimiento WHERE miembro_id = ?", (miembro_id,)).fetchone()[0])


def saldos(conn: sqlite3.Connection) -> dict[str, int]:
    return {
        fila[0]: int(fila[1])
        for fila in conn.execute("SELECT miembro_id, SUM(puntos) FROM movimiento GROUP BY miembro_id")
    }


def anotar(conn: sqlite3.Connection, miembro_id: str, puntos: int, tipo: str, ref: str | None = None, nota: str | None = None) -> int:
    cur = conn.execute(
        "INSERT INTO movimiento (miembro_id, puntos, tipo, ref, nota, fecha, creado) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (miembro_id, int(puntos), tipo, ref, nota, reloj.hoy().isoformat(), reloj.ahora_utc_iso()),
    )
    return int(cur.lastrowid)


def ajustar_puntos(conn: sqlite3.Connection, miembro_id: str, puntos: int, nota: str) -> int:
    miembro(conn, miembro_id)
    if not isinstance(puntos, int) or puntos == 0:
        raise ErrorRegla("El ajuste debe ser un número entero distinto de cero")
    if abs(puntos) > 10000:
        raise ErrorRegla("El ajuste es demasiado grande")
    nota = _texto(nota, "el motivo del ajuste", 200)
    mov = anotar(conn, miembro_id, puntos, "ajuste", nota=nota)
    subir_revision(conn)
    return mov


def crear_miembro(conn: sqlite3.Connection, datos: dict) -> str:
    id_ = nuevo_id("m")
    orden = conn.execute("SELECT COALESCE(MAX(orden), -1) + 1 FROM miembro").fetchone()[0]
    rol = datos.get("rol", "nino")
    if rol not in ("adulto", "nino"):
        raise ErrorRegla("El rol debe ser adulto o nino")
    nino = rol == "nino"
    conn.execute(
        "INSERT INTO miembro (id, nombre, avatar, color, rol, rutinas, desayuno, orden, activo, creado)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)",
        (
            id_,
            _texto(datos.get("nombre"), "el nombre", 40),
            (datos.get("avatar") or "🙂").strip()[:8],
            (datos.get("color") or "bg-blue-500").strip()[:40],
            rol,
            int(bool(datos.get("rutinas", nino))),
            int(bool(datos.get("desayuno", nino))),
            orden,
            reloj.ahora_utc_iso(),
        ),
    )
    if nino:
        from .familystars import asegurar_iniciales

        asegurar_iniciales(conn)  # el niño nuevo estrena su meta de estrellas de ejemplo
    subir_revision(conn)
    return id_


def editar_miembro(conn: sqlite3.Connection, miembro_id: str, datos: dict) -> None:
    actual = miembro(conn, miembro_id)
    rol = datos.get("rol", actual["rol"])
    if rol not in ("adulto", "nino"):
        raise ErrorRegla("El rol debe ser adulto o nino")
    conn.execute(
        "UPDATE miembro SET nombre = ?, avatar = ?, color = ?, rol = ?, rutinas = ?, desayuno = ?, orden = ? WHERE id = ?",
        (
            _texto(datos.get("nombre", actual["nombre"]), "el nombre", 40),
            (datos.get("avatar", actual["avatar"]) or "🙂").strip()[:8],
            (datos.get("color", actual["color"]) or "bg-blue-500").strip()[:40],
            rol,
            int(bool(datos.get("rutinas", actual["rutinas"]))),
            int(bool(datos.get("desayuno", actual["desayuno"]))),
            int(datos.get("orden", actual["orden"])),
            miembro_id,
        ),
    )
    subir_revision(conn)


def eliminar_miembro(conn: sqlite3.Connection, miembro_id: str, destino_id: str | None) -> dict:
    """Retira a un miembro sin perder historial.

    - Sus tareas pasan a ``destino_id`` o, si no se indica, se desactivan.
    - Sus eventos pasan a ``destino_id`` o quedan como eventos de toda la familia.
    - Sus elecciones de desayuno se borran.
    - El miembro queda archivado (``activo = 0``): sus movimientos y canjes se conservan.
    """
    miembro(conn, miembro_id)
    if destino_id:
        if destino_id == miembro_id:
            raise ErrorRegla("No se pueden pasar las tareas al mismo miembro que se elimina")
        miembro(conn, destino_id)
    activos = conn.execute("SELECT COUNT(*) FROM miembro WHERE activo = 1").fetchone()[0]
    if activos <= 1:
        raise ErrorRegla("Tiene que quedar al menos un miembro en la familia", 409)
    if destino_id:
        tareas = conn.execute("UPDATE tarea SET miembro_id = ? WHERE miembro_id = ? AND activa = 1", (destino_id, miembro_id)).rowcount
    else:
        tareas = conn.execute("UPDATE tarea SET activa = 0 WHERE miembro_id = ? AND activa = 1", (miembro_id,)).rowcount
    eventos = conn.execute("UPDATE evento SET miembro_id = ? WHERE miembro_id = ?", (destino_id, miembro_id)).rowcount
    conn.execute("DELETE FROM desayuno WHERE miembro_id = ?", (miembro_id,))
    conn.execute("UPDATE miembro SET activo = 0 WHERE id = ?", (miembro_id,))
    subir_revision(conn)
    return {"tareas": tareas, "eventos": eventos, "destino": destino_id}


# --------------------------------------------------------------------------- tareas

def tarea(conn: sqlite3.Connection, tarea_id: str) -> sqlite3.Row:
    fila = conn.execute("SELECT * FROM tarea WHERE id = ? AND activa = 1", (tarea_id,)).fetchone()
    if not fila:
        raise ErrorRegla("Esa tarea no existe", 404)
    return fila


def _validar_tarea(conn: sqlite3.Connection, datos: dict, actual: sqlite3.Row | None = None) -> tuple:
    def valor(clave: str):
        return datos.get(clave, actual[clave] if actual is not None else None)

    titulo = _texto(valor("titulo"), "el título", 80)
    miembro_id = valor("miembro_id")
    miembro(conn, miembro_id or "")
    franja = valor("franja") or "manana"
    if franja not in FRANJAS:
        raise ErrorRegla("La franja debe ser mañana, tarde o noche")
    try:
        puntos = int(valor("puntos") or 0)
    except (TypeError, ValueError):
        raise ErrorRegla("Los puntos deben ser un número") from None
    if not 0 <= puntos <= 1000:
        raise ErrorRegla("Los puntos de una tarea van de 0 a 1000")
    recurrente = int(bool(valor("recurrente") if valor("recurrente") is not None else True))
    tipo_dia = valor("tipo_dia") or "todos"
    if tipo_dia not in TIPOS_DIA_TAREA:
        raise ErrorRegla("El tipo de día debe ser siempre, días de cole o finde y festivos")
    return titulo, miembro_id, franja, puntos, recurrente, tipo_dia


def crear_tarea(conn: sqlite3.Connection, datos: dict) -> str:
    titulo, miembro_id, franja, puntos, recurrente, tipo_dia = _validar_tarea(conn, datos)
    id_ = nuevo_id("t")
    orden = conn.execute("SELECT COALESCE(MAX(orden), -1) + 1 FROM tarea").fetchone()[0]
    conn.execute(
        "INSERT INTO tarea (id, titulo, miembro_id, franja, puntos, recurrente, orden, activa, creado, tipo_dia)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
        (id_, titulo, miembro_id, franja, puntos, recurrente, orden, reloj.ahora_utc_iso(), tipo_dia),
    )
    subir_revision(conn)
    return id_


def editar_tarea(conn: sqlite3.Connection, tarea_id: str, datos: dict) -> None:
    actual = tarea(conn, tarea_id)
    titulo, miembro_id, franja, puntos, recurrente, tipo_dia = _validar_tarea(conn, datos, actual)
    conn.execute(
        "UPDATE tarea SET titulo = ?, miembro_id = ?, franja = ?, puntos = ?, recurrente = ?, tipo_dia = ? WHERE id = ?",
        (titulo, miembro_id, franja, puntos, recurrente, tipo_dia, tarea_id),
    )
    subir_revision(conn)


def eliminar_tarea(conn: sqlite3.Connection, tarea_id: str) -> None:
    """Se desactiva (no se borra) para conservar el historial; los puntos ganados se mantienen."""
    tarea(conn, tarea_id)
    conn.execute("UPDATE tarea SET activa = 0 WHERE id = ?", (tarea_id,))
    subir_revision(conn)


def hecha_vigente(conn: sqlite3.Connection, fila_tarea: sqlite3.Row, hoy: date) -> sqlite3.Row | None:
    """Las recurrentes cuentan como hechas solo hoy (el reinicio diario es implícito en la fecha de casa).
    Las no recurrentes, una vez hechas, quedan hechas."""
    if fila_tarea["recurrente"]:
        return conn.execute(
            "SELECT * FROM tarea_hecha WHERE tarea_id = ? AND fecha = ?", (fila_tarea["id"], hoy.isoformat())
        ).fetchone()
    return conn.execute(
        "SELECT * FROM tarea_hecha WHERE tarea_id = ? ORDER BY fecha DESC LIMIT 1", (fila_tarea["id"],)
    ).fetchone()


def marcar_tarea(conn: sqlite3.Connection, tarea_id: str, hecha: bool) -> dict:
    fila = tarea(conn, tarea_id)
    hoy = reloj.hoy()
    vigente = hecha_vigente(conn, fila, hoy)
    if hecha:
        if vigente:
            return {"cambio": False, "puntos": 0}
        mov = None
        if fila["puntos"]:
            mov = anotar(conn, fila["miembro_id"], fila["puntos"], "tarea", ref=tarea_id, nota=fila["titulo"])
        conn.execute(
            "INSERT INTO tarea_hecha (tarea_id, miembro_id, fecha, puntos, movimiento_id, creado) VALUES (?, ?, ?, ?, ?, ?)",
            (tarea_id, fila["miembro_id"], hoy.isoformat(), fila["puntos"], mov, reloj.ahora_utc_iso()),
        )
        subir_revision(conn)
        return {"cambio": True, "puntos": fila["puntos"]}
    if not vigente:
        return {"cambio": False, "puntos": 0}
    if vigente["fecha"] != hoy.isoformat():
        raise ErrorRegla("Solo se puede desmarcar el mismo día. Para corregir puntos antiguos usa un ajuste.", 409)
    if vigente["puntos"]:
        # Se devuelven exactamente los puntos que se ganaron (aunque la tarea haya cambiado de valor).
        anotar(conn, vigente["miembro_id"], -vigente["puntos"], "deshacer", ref=tarea_id, nota=fila["titulo"])
    conn.execute("DELETE FROM tarea_hecha WHERE id = ?", (vigente["id"],))
    subir_revision(conn)
    return {"cambio": True, "puntos": -vigente["puntos"]}


def reiniciar_rutinas_hoy(conn: sqlite3.Connection) -> int:
    """Vuelve a dejar pendientes las tareas recurrentes de hoy. Los puntos ya ganados se conservan."""
    hoy = reloj.hoy().isoformat()
    n = conn.execute(
        "DELETE FROM tarea_hecha WHERE fecha = ? AND tarea_id IN (SELECT id FROM tarea WHERE recurrente = 1)", (hoy,)
    ).rowcount
    subir_revision(conn)
    return n


# --------------------------------------------------------------------------- recompensas

def recompensa(conn: sqlite3.Connection, recompensa_id: str) -> sqlite3.Row:
    fila = conn.execute("SELECT * FROM recompensa WHERE id = ? AND activa = 1", (recompensa_id,)).fetchone()
    if not fila:
        raise ErrorRegla("Esa recompensa no existe", 404)
    return fila


def _validar_recompensa(datos: dict, actual: sqlite3.Row | None = None) -> tuple:
    def valor(clave: str):
        return datos[clave] if clave in datos else (actual[clave] if actual is not None else None)

    titulo = _texto(valor("titulo"), "el título", 80)
    icono = (valor("icono") or "🎁").strip()[:8]
    try:
        coste = int(valor("coste"))
    except (TypeError, ValueError):
        raise ErrorRegla("El coste debe ser un número") from None
    if not 0 <= coste <= 100000:
        raise ErrorRegla("El coste va de 0 a 100000 puntos")
    limite = valor("limite")
    periodo = valor("periodo")
    if limite in ("", 0, None) or periodo in ("", None):
        limite, periodo = None, None
    else:
        try:
            limite = int(limite)
        except (TypeError, ValueError):
            raise ErrorRegla("El límite debe ser un número") from None
        if limite < 1:
            raise ErrorRegla("El límite debe ser 1 o más")
        if periodo not in PERIODOS:
            raise ErrorRegla("El periodo debe ser día, semana o mes")
    return titulo, icono, coste, limite, periodo


def crear_recompensa(conn: sqlite3.Connection, datos: dict) -> str:
    titulo, icono, coste, limite, periodo = _validar_recompensa(datos)
    id_ = nuevo_id("r")
    orden = conn.execute("SELECT COALESCE(MAX(orden), -1) + 1 FROM recompensa").fetchone()[0]
    conn.execute(
        "INSERT INTO recompensa (id, titulo, icono, coste, limite, periodo, orden, activa, creado) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)",
        (id_, titulo, icono, coste, limite, periodo, orden, reloj.ahora_utc_iso()),
    )
    subir_revision(conn)
    return id_


def editar_recompensa(conn: sqlite3.Connection, recompensa_id: str, datos: dict) -> None:
    actual = recompensa(conn, recompensa_id)
    titulo, icono, coste, limite, periodo = _validar_recompensa(datos, actual)
    conn.execute(
        "UPDATE recompensa SET titulo = ?, icono = ?, coste = ?, limite = ?, periodo = ? WHERE id = ?",
        (titulo, icono, coste, limite, periodo, recompensa_id),
    )
    subir_revision(conn)


def eliminar_recompensa(conn: sqlite3.Connection, recompensa_id: str) -> None:
    recompensa(conn, recompensa_id)
    conn.execute("UPDATE recompensa SET activa = 0 WHERE id = ?", (recompensa_id,))
    subir_revision(conn)


def usos_en_periodo(conn: sqlite3.Connection, fila: sqlite3.Row, miembro_id: str, dia: date) -> int:
    if not fila["periodo"]:
        return 0
    inicio, fin = reloj.rango_periodo(fila["periodo"], dia)
    return int(
        conn.execute(
            "SELECT COUNT(*) FROM canje WHERE recompensa_id = ? AND miembro_id = ? AND anulado = 0 AND fecha BETWEEN ? AND ?",
            (fila["id"], miembro_id, inicio.isoformat(), fin.isoformat()),
        ).fetchone()[0]
    )


def canjear(conn: sqlite3.Connection, recompensa_id: str, miembro_id: str) -> dict:
    """Las recompensas se pueden canjear muchas veces; el límite (si lo hay) es por miembro y periodo."""
    fila = recompensa(conn, recompensa_id)
    persona = miembro(conn, miembro_id)
    disponible = saldo(conn, miembro_id)
    if disponible < fila["coste"]:
        raise ErrorRegla(f"A {persona['nombre']} le faltan {fila['coste'] - disponible} puntos", 409)
    if fila["limite"]:
        usados = usos_en_periodo(conn, fila, miembro_id, reloj.hoy())
        if usados >= fila["limite"]:
            texto = {"dia": "hoy", "semana": "esta semana", "mes": "este mes"}[fila["periodo"]]
            raise ErrorRegla(f"{persona['nombre']} ya ha usado «{fila['titulo']}» {usados} vez/veces {texto}", 409)
    mov = anotar(conn, miembro_id, -fila["coste"], "canje", ref=recompensa_id, nota=fila["titulo"])
    cur = conn.execute(
        "INSERT INTO canje (recompensa_id, miembro_id, titulo, coste, movimiento_id, fecha, creado) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (recompensa_id, miembro_id, fila["titulo"], fila["coste"], mov, reloj.hoy().isoformat(), reloj.ahora_utc_iso()),
    )
    subir_revision(conn)
    return {"canje_id": cur.lastrowid, "saldo": disponible - fila["coste"]}


def anular_canje(conn: sqlite3.Connection, canje_id: int) -> None:
    fila = conn.execute("SELECT * FROM canje WHERE id = ?", (canje_id,)).fetchone()
    if not fila:
        raise ErrorRegla("Ese canje no existe", 404)
    if fila["anulado"]:
        raise ErrorRegla("Ese canje ya estaba anulado", 409)
    anotar(conn, fila["miembro_id"], fila["coste"], "anulacion_canje", ref=str(canje_id), nota=fila["titulo"])
    conn.execute("UPDATE canje SET anulado = 1 WHERE id = ?", (canje_id,))
    subir_revision(conn)


# --------------------------------------------------------------------------- desayunos y cenas

def _validar_opcion(datos: dict) -> tuple[str, str]:
    return _texto(datos.get("etiqueta"), "el nombre", 80), (datos.get("icono") or "🍽️").strip()[:8]


def guardar_opciones(conn: sqlite3.Connection, tabla: str, opciones: list[dict]) -> None:
    """Sustituye la lista de opciones (desayuno o cena). Las elecciones de opciones borradas se eliminan."""
    if tabla not in ("opcion_desayuno", "opcion_cena"):
        raise ValueError(tabla)
    vistos: set[str] = set()
    filas = []
    for orden, opcion in enumerate(opciones):
        etiqueta, icono = _validar_opcion(opcion)
        id_ = (opcion.get("id") or "").strip() or nuevo_id("o")
        if id_ in vistos:
            raise ErrorRegla("Hay opciones repetidas")
        vistos.add(id_)
        filas.append((id_, etiqueta, icono, int(bool(opcion.get("por_defecto"))), orden))
    if tabla == "opcion_desayuno" and filas and not any(f[3] for f in filas):
        filas[0] = (*filas[0][:3], 1, filas[0][4])
    if tabla == "opcion_desayuno" and sum(f[3] for f in filas) > 1:
        primera = next(i for i, f in enumerate(filas) if f[3])
        filas = [(*f[:3], int(i == primera), f[4]) for i, f in enumerate(filas)]
    existentes = {f[0] for f in conn.execute(f"SELECT id FROM {tabla}")}
    for id_ in existentes - vistos:
        conn.execute(f"DELETE FROM {tabla} WHERE id = ?", (id_,))  # ON DELETE CASCADE limpia las elecciones
    for id_, etiqueta, icono, defecto, orden in filas:
        if tabla == "opcion_desayuno":
            conn.execute(
                "INSERT INTO opcion_desayuno (id, etiqueta, icono, por_defecto, orden) VALUES (?, ?, ?, ?, ?)"
                " ON CONFLICT(id) DO UPDATE SET etiqueta = excluded.etiqueta, icono = excluded.icono,"
                " por_defecto = excluded.por_defecto, orden = excluded.orden",
                (id_, etiqueta, icono, defecto, orden),
            )
        else:
            conn.execute(
                "INSERT INTO opcion_cena (id, etiqueta, icono, orden) VALUES (?, ?, ?, ?)"
                " ON CONFLICT(id) DO UPDATE SET etiqueta = excluded.etiqueta, icono = excluded.icono, orden = excluded.orden",
                (id_, etiqueta, icono, orden),
            )
    subir_revision(conn)


def elegir_desayuno(conn: sqlite3.Connection, miembro_id: str, opcion_id: str, fecha: str | None = None) -> None:
    persona = miembro(conn, miembro_id)
    if not persona["desayuno"]:
        raise ErrorRegla(f"{persona['nombre']} no tiene activada la elección de desayuno")
    if not conn.execute("SELECT 1 FROM opcion_desayuno WHERE id = ?", (opcion_id,)).fetchone():
        raise ErrorRegla("Esa opción de desayuno no existe", 404)
    dia = _fecha(fecha) if fecha else reloj.hoy()
    if not reloj.hoy() <= dia <= reloj.hoy() + timedelta(days=7):
        raise ErrorRegla("El desayuno se elige para hoy o los próximos días")
    conn.execute(
        "INSERT INTO desayuno (miembro_id, fecha, opcion_id) VALUES (?, ?, ?)"
        " ON CONFLICT(miembro_id, fecha) DO UPDATE SET opcion_id = excluded.opcion_id",
        (miembro_id, dia.isoformat(), opcion_id),
    )
    subir_revision(conn)


def planificar_cena(conn: sqlite3.Connection, fecha: str, opcion_id: str | None) -> None:
    dia = _fecha(fecha)
    if opcion_id is None:
        conn.execute("DELETE FROM cena WHERE fecha = ?", (dia.isoformat(),))
    else:
        if not conn.execute("SELECT 1 FROM opcion_cena WHERE id = ?", (opcion_id,)).fetchone():
            raise ErrorRegla("Esa opción de cena no existe", 404)
        conn.execute(
            "INSERT INTO cena (fecha, opcion_id) VALUES (?, ?) ON CONFLICT(fecha) DO UPDATE SET opcion_id = excluded.opcion_id",
            (dia.isoformat(), opcion_id),
        )
    subir_revision(conn)


# --------------------------------------------------------------------------- agenda

def _validar_evento(conn: sqlite3.Connection, datos: dict) -> tuple:
    titulo = _texto(datos.get("titulo"), "el título", 100)
    miembro_id = datos.get("miembro_id") or None
    if miembro_id:
        miembro(conn, miembro_id)
    fecha = _fecha(datos.get("fecha") or "").isoformat()
    inicio = (datos.get("hora_inicio") or "").strip() or None
    fin = (datos.get("hora_fin") or "").strip() or None
    for hora in (inicio, fin):
        if hora and not _HORA.match(hora):
            raise ErrorRegla("Las horas deben tener el formato HH:MM")
    if fin and not inicio:
        raise ErrorRegla("Si hay hora de fin también tiene que haber hora de inicio")
    if inicio and fin and fin < inicio:
        raise ErrorRegla("La hora de fin no puede ser anterior a la de inicio")
    nota = (datos.get("nota") or "").strip()[:300] or None
    return titulo, miembro_id, fecha, inicio, fin, nota


def crear_evento(conn: sqlite3.Connection, datos: dict) -> str:
    valores = _validar_evento(conn, datos)
    id_ = nuevo_id("e")
    conn.execute(
        "INSERT INTO evento (id, titulo, miembro_id, fecha, hora_inicio, hora_fin, nota, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (id_, *valores, reloj.ahora_utc_iso()),
    )
    subir_revision(conn)
    return id_


def editar_evento(conn: sqlite3.Connection, evento_id: str, datos: dict) -> None:
    if not conn.execute("SELECT 1 FROM evento WHERE id = ?", (evento_id,)).fetchone():
        raise ErrorRegla("Ese evento no existe", 404)
    valores = _validar_evento(conn, datos)
    conn.execute(
        "UPDATE evento SET titulo = ?, miembro_id = ?, fecha = ?, hora_inicio = ?, hora_fin = ?, nota = ? WHERE id = ?",
        (*valores, evento_id),
    )
    subir_revision(conn)


def eliminar_evento(conn: sqlite3.Connection, evento_id: str) -> None:
    if not conn.execute("DELETE FROM evento WHERE id = ?", (evento_id,)).rowcount:
        raise ErrorRegla("Ese evento no existe", 404)
    subir_revision(conn)


# --------------------------------------------------------------------------- disposición del resumen

def disposicion(conn: sqlite3.Connection) -> dict:
    try:
        valor = json.loads(leer_meta(conn, "disposicion") or "null")
    except json.JSONDecodeError:
        valor = None
    return normalizar_disposicion(valor)


def normalizar_disposicion(valor) -> dict:
    base = json.loads(json.dumps(DISPOSICION_INICIAL))
    if not isinstance(valor, dict):
        return base
    columnas = valor.get("columnas")
    base["columnas"] = columnas if columnas in (1, 2) else 2
    visibles = valor.get("visibles") or {}
    base["visibles"] = {s: bool(visibles.get(s, True)) for s in SECCIONES}
    orden = [s for s in (valor.get("orden") or []) if s in SECCIONES]
    base["orden"] = list(dict.fromkeys(orden + [s for s in SECCIONES if s not in orden]))
    return base


def guardar_disposicion(conn: sqlite3.Connection, valor: dict) -> dict:
    limpio = normalizar_disposicion(valor)
    escribir_meta(conn, "disposicion", json.dumps(limpio))
    subir_revision(conn)
    return limpio


# --------------------------------------------------------------------------- tipo de día del hogar

def modo_dia(conn: sqlite3.Connection) -> str:
    """Modo elegido por un adulto: auto (según el día de la semana), cole, finde, festivo o vacaciones."""
    valor = leer_meta(conn, "modo_dia", "auto")
    return valor if valor in MODOS_DIA else "auto"


def tipo_dia_hoy(conn: sqlite3.Connection, hoy: date | None = None) -> str:
    """Tipo de día efectivo: el modo fijado o, en «auto», según festivos (España y Murcia), fines de semana y vacaciones escolares de Murcia (hora de casa)."""
    modo = modo_dia(conn)
    if modo != "auto":
        return modo
    dia = hoy or reloj.hoy()
    # Festivos de España y Murcia, fines de semana y vacaciones escolares de Murcia.
    return calendario_escolar.tipo_dia_auto(dia)


def es_descanso(tipo_hoy: str) -> bool:
    return tipo_hoy in ("finde", "festivo", "vacaciones")


def tarea_aplica(tipo_dia_tarea: str | None, tipo_hoy: str) -> bool:
    """«todos» siempre; «cole» solo en días de cole; «descanso» solo en finde, festivo o vacaciones."""
    tipo = tipo_dia_tarea or "todos"
    if tipo == "cole":
        return tipo_hoy == "cole"
    if tipo == "descanso":
        return es_descanso(tipo_hoy)
    return True


def guardar_modo_dia(conn: sqlite3.Connection, valor) -> dict:
    if valor not in MODOS_DIA:
        raise ErrorRegla("El modo de día debe ser auto, cole, finde, festivo o vacaciones")
    escribir_meta(conn, "modo_dia", valor)
    subir_revision(conn)
    return {"modo_dia": valor, "tipo_dia_hoy": tipo_dia_hoy(conn)}
