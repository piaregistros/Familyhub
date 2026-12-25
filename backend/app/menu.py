"""Planificador de comidas: catálogo de platos (las antiguas «opciones de cena»), menú semanal de comida y cena,
quién come en casa, platos por persona y lista de la compra.

Reutiliza lo que ya había:
- ``opcion_cena`` es el catálogo de platos (se le añaden ingredientes y categoría de la compra).
- ``cena`` es la cena planificada de cada fecha; ``comida`` es la comida de cada fecha.
- ``PUT /api/cenas`` sigue funcionando igual que antes.
"""
from __future__ import annotations

import json
import re
import sqlite3
import unicodedata
from datetime import date, timedelta

from . import calendario_escolar, reloj
from .db import subir_revision
from .reglas import ErrorRegla, _fecha, _texto, miembro, nuevo_id

MOMENTOS = ("almuerzo", "comida", "cena")
TABLA_MOMENTO = {"almuerzo": "almuerzo", "comida": "comida", "cena": "cena"}
TIPOS_PLATO = ("almuerzo", "comida", "cena")
TIPOS_POR_DEFECTO = ["comida", "cena"]

CATEGORIAS = (
    ("frutas_verduras", "Frutas y verduras"),
    ("carne_pescado", "Carne y pescado"),
    ("lacteos_huevos", "Lácteos y huevos"),
    ("panaderia", "Panadería"),
    ("despensa", "Despensa"),
    ("congelados", "Congelados"),
    ("bebidas", "Bebidas"),
    ("limpieza_hogar", "Limpieza y hogar"),
    ("otros", "Otros"),
)
IDS_CATEGORIA = tuple(c for c, _ in CATEGORIAS)


# --------------------------------------------------------------------------- utilidades

def clave_ingrediente(nombre: str) -> str:
    """Clave para agrupar el mismo ingrediente escrito distinto: sin mayúsculas, acentos ni espacios de más."""
    base = unicodedata.normalize("NFKD", nombre.strip().lower())
    base = "".join(c for c in base if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", base)


def _categoria(valor) -> str:
    return valor if valor in IDS_CATEGORIA else "otros"


def _ingredientes(valor) -> list[dict]:
    """Normaliza la lista de ingredientes de un plato: [{nombre, cantidad, categoria}]."""
    if valor is None:
        return []
    if isinstance(valor, str):
        # Texto con un ingrediente por línea o separados por comas: "500 g de pasta, tomate".
        valor = [{"nombre": p} for p in re.split(r"[\n,;]+", valor)]
    if not isinstance(valor, list):
        raise ErrorRegla("Los ingredientes deben ser una lista")
    salida: list[dict] = []
    vistos: set[str] = set()
    for item in valor:
        if isinstance(item, str):
            item = {"nombre": item}
        if not isinstance(item, dict):
            raise ErrorRegla("Ingrediente no válido")
        nombre = (item.get("nombre") or "").strip()
        if not nombre:
            continue
        if len(nombre) > 80:
            raise ErrorRegla("El nombre de un ingrediente es demasiado largo (máximo 80 caracteres)")
        clave = clave_ingrediente(nombre)
        if clave in vistos:
            continue
        vistos.add(clave)
        salida.append({
            "nombre": nombre,
            "cantidad": (item.get("cantidad") or "").strip()[:40],
            "categoria": _categoria(item.get("categoria")),
        })
    if len(salida) > 40:
        raise ErrorRegla("Demasiados ingredientes en un plato (máximo 40)")
    return salida


def _leer_ingredientes(texto: str | None) -> list[dict]:
    try:
        datos = json.loads(texto or "[]")
    except ValueError:
        return []
    return datos if isinstance(datos, list) else []


def leer_tipos(texto) -> list[str]:
    """Tipos de un plato (almuerzo, comida, cena) desde la columna JSON; si falta o está mal, comida y cena."""
    if isinstance(texto, list):
        datos = texto
    else:
        try:
            datos = json.loads(texto or "null")
        except (ValueError, TypeError):
            datos = None
    if not isinstance(datos, list):
        return list(TIPOS_POR_DEFECTO)
    tipos = [t for t in TIPOS_PLATO if t in datos]
    return tipos or list(TIPOS_POR_DEFECTO)


def _tipos_entrada(valor) -> list[str]:
    if isinstance(valor, str):
        valor = [v.strip() for v in re.split(r"[,\s]+", valor) if v.strip()]
    if not isinstance(valor, list):
        raise ErrorRegla("Los tipos del plato deben ser una lista")
    desconocidos = [v for v in valor if v not in TIPOS_PLATO]
    if desconocidos:
        raise ErrorRegla("Los tipos del plato solo pueden ser almuerzo, comida o cena")
    tipos = [t for t in TIPOS_PLATO if t in valor]
    if not tipos:
        raise ErrorRegla("Marca al menos un tipo: almuerzo de cole, comida o cena")
    return tipos


def platos(conn: sqlite3.Connection) -> list[dict]:
    salida = []
    for f in conn.execute("SELECT id, etiqueta, icono, orden, ingredientes, categoria, tipos, rapido FROM opcion_cena ORDER BY orden"):
        p = dict(f)
        p["ingredientes"] = _leer_ingredientes(p["ingredientes"])
        p["tipos"] = leer_tipos(p["tipos"])
        p["rapido"] = bool(p["rapido"])
        salida.append(p)
    return salida


def _plato_existe(conn: sqlite3.Connection, opcion_id: str) -> None:
    if not conn.execute("SELECT 1 FROM opcion_cena WHERE id = ?", (opcion_id,)).fetchone():
        raise ErrorRegla("Ese plato no existe", 404)


def _momento(valor: str) -> str:
    if valor not in MOMENTOS:
        raise ErrorRegla("El momento debe ser «almuerzo», «comida» o «cena»")
    return valor


def lunes_semana(valor: str | None) -> date:
    return reloj.lunes_de(_fecha(valor, "semana") if valor else reloj.hoy())


# --------------------------------------------------------------------------- catálogo de platos

def guardar_plato(conn: sqlite3.Connection, plato_id: str | None, datos: dict) -> str:
    """Crea o edita un plato del catálogo (nombre, icono, categoría, ingredientes, tipos y si es rápido).

    Si no se envían ``tipos`` o ``rapido`` al editar, se conservan los que tenía.
    """
    etiqueta = _texto(datos.get("etiqueta"), "el nombre del plato", 80)
    icono = (datos.get("icono") or "🍽️").strip()[:8] or "🍽️"
    categoria = _categoria(datos.get("categoria"))
    ingredientes = _ingredientes(datos.get("ingredientes"))
    repetido = conn.execute(
        "SELECT id FROM opcion_cena WHERE lower(trim(etiqueta)) = lower(?)", (etiqueta,)
    ).fetchone()
    if plato_id:
        _plato_existe(conn, plato_id)
        if repetido and repetido["id"] != plato_id:
            raise ErrorRegla("Ya hay un plato con ese nombre", 409)
        actual = conn.execute("SELECT tipos, rapido FROM opcion_cena WHERE id = ?", (plato_id,)).fetchone()
        tipos = _tipos_entrada(datos["tipos"]) if datos.get("tipos") is not None else leer_tipos(actual["tipos"])
        rapido = bool(datos["rapido"]) if datos.get("rapido") is not None else bool(actual["rapido"])
        conn.execute(
            "UPDATE opcion_cena SET etiqueta = ?, icono = ?, categoria = ?, ingredientes = ?, tipos = ?, rapido = ? WHERE id = ?",
            (etiqueta, icono, categoria, json.dumps(ingredientes, ensure_ascii=False),
             json.dumps(tipos), int(rapido), plato_id),
        )
    else:
        if repetido:
            raise ErrorRegla("Ya hay un plato con ese nombre", 409)
        tipos = _tipos_entrada(datos["tipos"]) if datos.get("tipos") is not None else list(TIPOS_POR_DEFECTO)
        rapido = bool(datos.get("rapido"))
        plato_id = nuevo_id("p")
        orden = conn.execute("SELECT COALESCE(MAX(orden), -1) + 1 FROM opcion_cena").fetchone()[0]
        conn.execute(
            "INSERT INTO opcion_cena (id, etiqueta, icono, orden, categoria, ingredientes, tipos, rapido)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (plato_id, etiqueta, icono, orden, categoria, json.dumps(ingredientes, ensure_ascii=False),
             json.dumps(tipos), int(rapido)),
        )
    subir_revision(conn)
    return plato_id


def borrar_plato(conn: sqlite3.Connection, plato_id: str) -> None:
    _plato_existe(conn, plato_id)
    conn.execute("DELETE FROM opcion_cena WHERE id = ?", (plato_id,))  # CASCADE quita el plato del menú
    subir_revision(conn)


# --------------------------------------------------------------------------- menú

def planificar(conn: sqlite3.Connection, fecha: str, momento: str, opcion_id: str | None,
               por_persona: dict | None = None) -> None:
    """Pone (o quita, con opcion_id None) el plato de un almuerzo, comida o cena.

    ``por_persona``: {miembro_id: opcion_id | None}. None en un miembro = come el plato del día.
    Si no se envía, se conservan los platos por persona que ya hubiera (salvo al quitar el plato del día).
    """
    _momento(momento)
    dia = _fecha(fecha).isoformat()
    tabla = TABLA_MOMENTO[momento]
    if opcion_id is None:
        conn.execute(f"DELETE FROM {tabla} WHERE fecha = ?", (dia,))
        conn.execute("DELETE FROM comida_persona WHERE fecha = ? AND momento = ?", (dia, momento))
    else:
        _plato_existe(conn, opcion_id)
        conn.execute(
            f"INSERT INTO {tabla} (fecha, opcion_id) VALUES (?, ?) ON CONFLICT(fecha) DO UPDATE SET opcion_id = excluded.opcion_id",
            (dia, opcion_id),
        )
    if por_persona is not None and opcion_id is not None:
        if not isinstance(por_persona, dict):
            raise ErrorRegla("Los platos por persona no son válidos")
        for miembro_id, plato in por_persona.items():
            miembro(conn, miembro_id, solo_activos=False)
            if plato is None or plato == "" or plato == opcion_id:
                conn.execute(
                    "DELETE FROM comida_persona WHERE fecha = ? AND momento = ? AND miembro_id = ?",
                    (dia, momento, miembro_id),
                )
            else:
                _plato_existe(conn, str(plato))
                conn.execute(
                    "INSERT INTO comida_persona (fecha, momento, miembro_id, opcion_id) VALUES (?, ?, ?, ?)"
                    " ON CONFLICT(fecha, momento, miembro_id) DO UPDATE SET opcion_id = excluded.opcion_id",
                    (dia, momento, miembro_id, str(plato)),
                )
    subir_revision(conn)


def marcar_presencia(conn: sqlite3.Connection, fecha: str, miembro_id: str, momento: str, en_casa: bool) -> None:
    _momento(momento)
    miembro(conn, miembro_id, solo_activos=False)
    dia = _fecha(fecha).isoformat()
    if en_casa:
        conn.execute("DELETE FROM presencia WHERE fecha = ? AND miembro_id = ? AND momento = ?", (dia, miembro_id, momento))
    else:
        conn.execute(
            "INSERT INTO presencia (fecha, miembro_id, momento, en_casa) VALUES (?, ?, ?, 0)"
            " ON CONFLICT(fecha, miembro_id, momento) DO UPDATE SET en_casa = 0",
            (dia, miembro_id, momento),
        )
    subir_revision(conn)


def copiar_semana(conn: sqlite3.Connection, destino: str | None, sobrescribir: bool = False) -> dict:
    """Copia el menú (almuerzo, comida, cena, platos por persona y quién come fuera) de la semana anterior a ``destino``.

    Sin ``sobrescribir`` solo rellena los huecos: lo que ya esté planificado en la semana destino se conserva.
    """
    lunes = lunes_semana(destino)
    origen = lunes - timedelta(days=7)
    copiados = 0
    for i in range(7):
        d_origen = (origen + timedelta(days=i)).isoformat()
        d_destino = (lunes + timedelta(days=i)).isoformat()
        for momento in MOMENTOS:
            tabla = TABLA_MOMENTO[momento]
            fila = conn.execute(f"SELECT opcion_id FROM {tabla} WHERE fecha = ?", (d_origen,)).fetchone()
            if not fila:
                continue
            ya = conn.execute(f"SELECT 1 FROM {tabla} WHERE fecha = ?", (d_destino,)).fetchone()
            if ya and not sobrescribir:
                continue
            conn.execute(
                f"INSERT INTO {tabla} (fecha, opcion_id) VALUES (?, ?) ON CONFLICT(fecha) DO UPDATE SET opcion_id = excluded.opcion_id",
                (d_destino, fila["opcion_id"]),
            )
            conn.execute("DELETE FROM comida_persona WHERE fecha = ? AND momento = ?", (d_destino, momento))
            conn.execute(
                "INSERT INTO comida_persona (fecha, momento, miembro_id, opcion_id)"
                " SELECT ?, momento, miembro_id, opcion_id FROM comida_persona WHERE fecha = ? AND momento = ?",
                (d_destino, d_origen, momento),
            )
            conn.execute("DELETE FROM presencia WHERE fecha = ? AND momento = ?", (d_destino, momento))
            conn.execute(
                "INSERT INTO presencia (fecha, miembro_id, momento, en_casa)"
                " SELECT ?, miembro_id, momento, en_casa FROM presencia WHERE fecha = ? AND momento = ?",
                (d_destino, d_origen, momento),
            )
            copiados += 1
    subir_revision(conn)
    return {"copiados": copiados, "desde": origen.isoformat(), "hasta": lunes.isoformat()}


def _personas_menu(conn: sqlite3.Connection) -> list[dict]:
    return [
        dict(f)
        for f in conn.execute(
            "SELECT id, nombre, avatar, color, rol FROM miembro WHERE activo = 1 ORDER BY orden, nombre"
        )
    ]


def semana_menu(conn: sqlite3.Connection, semana: str | None = None) -> dict:
    lunes = lunes_semana(semana)
    domingo = lunes + timedelta(days=6)
    desde, hasta = lunes.isoformat(), domingo.isoformat()
    personas = _personas_menu(conn)
    base = {
        m: {f["fecha"]: f["opcion_id"] for f in conn.execute(
            f"SELECT fecha, opcion_id FROM {TABLA_MOMENTO[m]} WHERE fecha BETWEEN ? AND ?", (desde, hasta))}
        for m in MOMENTOS
    }
    por_persona: dict[tuple[str, str], dict[str, str]] = {}
    for f in conn.execute(
        "SELECT fecha, momento, miembro_id, opcion_id FROM comida_persona WHERE fecha BETWEEN ? AND ?", (desde, hasta)
    ):
        por_persona.setdefault((f["fecha"], f["momento"]), {})[f["miembro_id"]] = f["opcion_id"]
    fuera: dict[tuple[str, str], list[str]] = {}
    for f in conn.execute(
        "SELECT fecha, momento, miembro_id FROM presencia WHERE en_casa = 0 AND fecha BETWEEN ? AND ?", (desde, hasta)
    ):
        fuera.setdefault((f["fecha"], f["momento"]), []).append(f["miembro_id"])
    dias = []
    for i in range(7):
        dia = (lunes + timedelta(days=i)).isoformat()
        entrada: dict = {"fecha": dia, "tipo_dia": calendario_escolar.tipo_dia_auto(date.fromisoformat(dia))}
        for m in MOMENTOS:
            no_comen = [p["id"] for p in personas if p["id"] in fuera.get((dia, m), [])]
            entrada[m] = {
                "plato_id": base[m].get(dia),
                "por_persona": por_persona.get((dia, m), {}),
                "fuera": no_comen,
                "comen": len(personas) - len(no_comen),
            }
        dias.append(entrada)
    anterior = origen_tiene_menu(conn, lunes - timedelta(days=7))
    return {
        "hoy": reloj.hoy().isoformat(),
        "semana": {"desde": desde, "hasta": hasta},
        "anterior_con_menu": anterior,
        "personas": personas,
        "platos": platos(conn),
        "categorias": [{"id": c, "nombre": n} for c, n in CATEGORIAS],
        "dias": dias,
    }


def origen_tiene_menu(conn: sqlite3.Connection, lunes: date) -> bool:
    desde, hasta = lunes.isoformat(), (lunes + timedelta(days=6)).isoformat()
    for tabla in ("almuerzo", "comida", "cena"):
        if conn.execute(f"SELECT 1 FROM {tabla} WHERE fecha BETWEEN ? AND ? LIMIT 1", (desde, hasta)).fetchone():
            return True
    return False


# --------------------------------------------------------------------------- lista de la compra

def lista_compra(conn: sqlite3.Connection, semana: str | None = None, incluir_quitados: bool = False) -> dict:
    lunes = lunes_semana(semana)
    datos = semana_menu(conn, lunes.isoformat())
    catalogo = {p["id"]: p for p in datos["platos"]}
    agrupado: dict[str, dict] = {}
    for dia in datos["dias"]:
        for m in MOMENTOS:
            comida = dia[m]
            if not comida["plato_id"] or comida["comen"] == 0:
                continue
            fuera = set(comida["fuera"])
            # Un plato cuenta una vez por cada persona que lo come ese día (escala la compra a quien está en casa).
            cuenta: dict[str, int] = {}
            for p in datos["personas"]:
                if p["id"] in fuera:
                    continue
                plato = comida["por_persona"].get(p["id"], comida["plato_id"])
                cuenta[plato] = cuenta.get(plato, 0) + 1
            for plato_id, personas in cuenta.items():
                plato = catalogo.get(plato_id)
                if not plato:
                    continue
                for ing in plato["ingredientes"]:
                    clave = clave_ingrediente(ing["nombre"])
                    item = agrupado.setdefault(clave, {
                        "clave": clave, "nombre": ing["nombre"], "categoria": ing.get("categoria") or "otros",
                        "cantidades": [], "platos": [], "personas": 0,
                    })
                    cantidad = (ing.get("cantidad") or "").strip()
                    if cantidad and cantidad not in item["cantidades"]:
                        item["cantidades"].append(cantidad)
                    if plato["etiqueta"] not in item["platos"]:
                        item["platos"].append(plato["etiqueta"])
                    item["personas"] += personas
    estados = {
        f["clave"]: dict(f)
        for f in conn.execute("SELECT clave, comprado, quitado FROM compra_estado WHERE semana = ?", (lunes.isoformat(),))
    }
    menu_items = []
    for clave, item in agrupado.items():
        est = estados.get(clave, {})
        if est.get("quitado") and not incluir_quitados:
            continue
        item["comprado"] = bool(est.get("comprado"))
        item["quitado"] = bool(est.get("quitado"))
        item["origen"] = "menu"
        menu_items.append(item)
    manuales = []
    for f in conn.execute("SELECT * FROM compra_manual ORDER BY creado, rowid"):
        manuales.append({
            "clave": f"manual:{f['id']}", "id": f["id"], "nombre": f["nombre"], "categoria": f["categoria"],
            "cantidades": [f["cantidad"]] if f["cantidad"] else [], "platos": [], "personas": None,
            "comprado": bool(f["comprado"]), "quitado": False, "origen": "manual",
        })
    orden_cat = {c: i for i, c in enumerate(IDS_CATEGORIA)}
    articulos = sorted(menu_items + manuales, key=lambda a: (a["comprado"], orden_cat.get(a["categoria"], 99), clave_ingrediente(a["nombre"])))
    return {
        "semana": {"desde": lunes.isoformat(), "hasta": (lunes + timedelta(days=6)).isoformat()},
        "categorias": [{"id": c, "nombre": n} for c, n in CATEGORIAS],
        "articulos": articulos,
        "pendientes": sum(1 for a in articulos if not a["comprado"]),
        "total": len(articulos),
    }


def anadir_manual(conn: sqlite3.Connection, datos: dict) -> str:
    nombre = _texto(datos.get("nombre"), "el nombre del artículo", 80)
    cantidad = (datos.get("cantidad") or "").strip()[:40]
    categoria = _categoria(datos.get("categoria"))
    id_ = nuevo_id("c")
    conn.execute(
        "INSERT INTO compra_manual (id, nombre, cantidad, categoria, comprado, creado) VALUES (?, ?, ?, ?, 0, ?)",
        (id_, nombre, cantidad, categoria, reloj.ahora_utc_iso()),
    )
    subir_revision(conn)
    return id_


def marcar_compra(conn: sqlite3.Connection, semana: str | None, clave: str, comprado: bool) -> None:
    clave = (clave or "").strip()
    if not clave:
        raise ErrorRegla("Falta el artículo")
    if clave.startswith("manual:"):
        cur = conn.execute("UPDATE compra_manual SET comprado = ? WHERE id = ?", (int(bool(comprado)), clave[7:]))
        if cur.rowcount == 0:
            raise ErrorRegla("Ese artículo no existe", 404)
    else:
        lunes = lunes_semana(semana).isoformat()
        conn.execute(
            "INSERT INTO compra_estado (semana, clave, comprado) VALUES (?, ?, ?)"
            " ON CONFLICT(semana, clave) DO UPDATE SET comprado = excluded.comprado",
            (lunes, clave_ingrediente(clave), int(bool(comprado))),
        )
    subir_revision(conn)


def quitar_articulo(conn: sqlite3.Connection, semana: str | None, clave: str) -> None:
    """Borra un artículo manual o esconde uno del menú solo para esa semana."""
    clave = (clave or "").strip()
    if not clave:
        raise ErrorRegla("Falta el artículo")
    if clave.startswith("manual:"):
        cur = conn.execute("DELETE FROM compra_manual WHERE id = ?", (clave[7:],))
        if cur.rowcount == 0:
            raise ErrorRegla("Ese artículo no existe", 404)
    else:
        lunes = lunes_semana(semana).isoformat()
        conn.execute(
            "INSERT INTO compra_estado (semana, clave, quitado) VALUES (?, ?, 1)"
            " ON CONFLICT(semana, clave) DO UPDATE SET quitado = 1",
            (lunes, clave_ingrediente(clave)),
        )
    subir_revision(conn)


def limpiar_comprados(conn: sqlite3.Connection, semana: str | None) -> int:
    """Quita de la lista los artículos ya comprados: borra los manuales comprados y esconde los del menú de esa semana."""
    lunes = lunes_semana(semana).isoformat()
    lista = lista_compra(conn, lunes)
    n = 0
    for a in lista["articulos"]:
        if a["comprado"]:
            quitar_articulo(conn, lunes, a["clave"])
            n += 1
    subir_revision(conn)
    return n
