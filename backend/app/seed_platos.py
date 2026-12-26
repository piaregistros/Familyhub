"""Importador idempotente del catálogo inicial de platos e ingredientes de Family Hub.

Lee backend/seeds/catalogo_platos_es.json e inserta únicamente los platos que no existan
todavía en opcion_cena (comparando por nombre normalizado sin tildes ni mayúsculas) para
no duplicar ni sobrescribir nada que la familia ya haya añadido o editado.
"""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from . import menu
from .db import subir_revision
from .reglas import ErrorRegla, nuevo_id

RUTA_CATALOGO_POR_DEFECTO = Path(__file__).resolve().parent.parent / "seeds" / "catalogo_platos_es.json"


def _formatear_cantidad(cantidad: object, unidad: object) -> str:
    cant = str(cantidad).strip() if cantidad is not None else ""
    uni = str(unidad).strip() if unidad is not None else ""
    if cant and uni:
        return f"{cant} {uni}"[:40]
    return (cant or uni)[:40]


def normalizar_ingrediente(item: dict) -> dict:
    """Convierte un ingrediente del catálogo JSON al formato exacto de opcion_cena.ingredientes."""
    if not isinstance(item, dict):
        raise ErrorRegla("Ingrediente no válido en el catálogo")
    nombre = str(item.get("nombre") or "").strip()
    if not nombre:
        raise ErrorRegla("Hay un ingrediente sin nombre en el catálogo")
    categoria = str(item.get("categoria") or "otros").strip()
    if categoria not in menu.IDS_CATEGORIA:
        raise ErrorRegla(f"Categoría de ingrediente desconocida en el catálogo: {categoria}")
    return {
        "nombre": nombre[:80],
        "cantidad": _formatear_cantidad(item.get("cantidad"), item.get("unidad")),
        "categoria": categoria,
    }


def cargar_catalogo(ruta: Path | str | None = None) -> list[dict]:
    """Carga y valida el catálogo editable de platos desde JSON."""
    archivo = Path(ruta) if ruta else RUTA_CATALOGO_POR_DEFECTO
    if not archivo.is_file():
        raise ErrorRegla(f"No se encuentra el archivo de catálogo: {archivo}", 404)
    try:
        crudo = json.loads(archivo.read_text(encoding="utf-8"))
    except ValueError as exc:
        raise ErrorRegla(f"El catálogo JSON no es válido: {exc}") from exc

    lista = crudo.get("platos") if isinstance(crudo, dict) else crudo
    if not isinstance(lista, list) or not lista:
        raise ErrorRegla("El catálogo no contiene una lista válida de platos")

    salida: list[dict] = []
    vistos: set[str] = set()
    for idx, entrada in enumerate(lista, start=1):
        if not isinstance(entrada, dict):
            raise ErrorRegla(f"Entrada #{idx} del catálogo no válida")
        etiqueta = str(entrada.get("etiqueta") or "").strip()
        if not etiqueta or len(etiqueta) > 80:
            raise ErrorRegla(f"Nombre de plato no válido en entrada #{idx}")
        clave = menu.clave_ingrediente(etiqueta)
        if clave in vistos:
            raise ErrorRegla(f"Plato duplicado en el catálogo: {etiqueta}")
        vistos.add(clave)

        icono = str(entrada.get("icono") or "🍽️").strip()[:8] or "🍽️"
        tipos = menu._tipos_entrada(entrada.get("tipos"))
        rapido = bool(entrada.get("rapido", False))
        categoria = str(entrada.get("categoria") or "otros").strip()
        if categoria not in menu.IDS_CATEGORIA:
            raise ErrorRegla(f"Categoría de plato desconocida en «{etiqueta}»: {categoria}")

        crudos_ing = entrada.get("ingredientes")
        if not isinstance(crudos_ing, list) or not crudos_ing:
            raise ErrorRegla(f"El plato «{etiqueta}» debe tener al menos un ingrediente")
        ingredientes = menu._ingredientes([normalizar_ingrediente(i) for i in crudos_ing])
        if not ingredientes:
            raise ErrorRegla(f"El plato «{etiqueta}» no tiene ingredientes válidos")

        salida.append({
            "etiqueta": etiqueta,
            "icono": icono,
            "tipos": tipos,
            "rapido": rapido,
            "categoria": categoria,
            "notas": str(entrada.get("notas") or "").strip(),
            "ingredientes": ingredientes,
        })
    return salida


def importar_catalogo_base(
    conn: sqlite3.Connection,
    *,
    ruta: Path | str | None = None,
    solo_faltantes: bool = True,
    dry_run: bool = False,
) -> dict:
    """Importa el catálogo base de forma idempotente en opcion_cena.

    - Compara por nombre normalizado (menu.clave_ingrediente: sin tildes, minúsculas ni espacios extra).
    - Con solo_faltantes=True (por defecto) nunca sobrescribe ni borra platos existentes.
    - Con dry_run=True no modifica la base de datos ni incrementa la revisión.
    """
    catalogo = cargar_catalogo(ruta)
    existentes = {
        menu.clave_ingrediente(fila["etiqueta"])
        for fila in conn.execute("SELECT etiqueta FROM opcion_cena")
    }
    orden = conn.execute("SELECT COALESCE(MAX(orden), -1) + 1 FROM opcion_cena").fetchone()[0]

    insertados: list[str] = []
    omitidos: list[str] = []

    for plato in catalogo:
        clave = menu.clave_ingrediente(plato["etiqueta"])
        if clave in existentes:
            if solo_faltantes:
                omitidos.append(plato["etiqueta"])
                continue
            omitidos.append(plato["etiqueta"])
            continue

        if not dry_run:
            conn.execute(
                "INSERT INTO opcion_cena (id, etiqueta, icono, orden, categoria, ingredientes, tipos, rapido)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    nuevo_id("p"),
                    plato["etiqueta"],
                    plato["icono"],
                    orden + len(insertados),
                    plato["categoria"],
                    json.dumps(plato["ingredientes"], ensure_ascii=False),
                    json.dumps(plato["tipos"]),
                    int(plato["rapido"]),
                ),
            )
        existentes.add(clave)
        insertados.append(plato["etiqueta"])

    if not dry_run and insertados:
        subir_revision(conn)

    return {
        "insertados": len(insertados),
        "omitidos": len(omitidos),
        "total": len(catalogo),
        "dry_run": dry_run,
        "platos_insertados": insertados,
        "platos_omitidos": omitidos,
    }
