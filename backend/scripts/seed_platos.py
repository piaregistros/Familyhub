#!/usr/bin/env python3
"""CLI para importar el catálogo inicial editable de platos en Family Hub.

Ejemplos:
    python backend/scripts/seed_platos.py --dry-run
    python backend/scripts/seed_platos.py --db /var/lib/familyhub/familyhub.db
    python backend/scripts/seed_platos.py --db /var/lib/familyhub/familyhub.db --solo-faltantes
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import config, seed_platos  # noqa: E402
from app.db import conectar, migrar, transaccion  # noqa: E402


def parsear_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Importa de forma idempotente el catálogo inicial de platos españoles en Family Hub."
    )
    parser.add_argument(
        "--db",
        default=None,
        help="Ruta a la base de datos SQLite (por defecto: FAMILYHUB_DB o ruta configurada).",
    )
    parser.add_argument(
        "--archivo",
        default=None,
        help="Ruta alternativa a un archivo JSON de catálogo de platos.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Simula la importación sin modificar la base de datos.",
    )
    parser.add_argument(
        "--solo-faltantes",
        action="store_true",
        default=True,
        help="Inserta solo platos que no existan ya (comportamiento por defecto).",
    )
    parser.add_argument(
        "--verbose",
        "-v",
        action="store_true",
        help="Muestra la lista detallada de platos insertados y omitidos.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parsear_args(argv)
    ruta_db = args.db or config.db_path()
    conn = conectar(ruta_db)
    try:
        if not args.dry_run:
            migrar(conn)
            with transaccion(conn):
                res = seed_platos.importar_catalogo_base(
                    conn,
                    ruta=args.archivo,
                    solo_faltantes=args.solo_faltantes,
                    dry_run=False,
                )
        else:
            tiene_tabla = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'opcion_cena'"
            ).fetchone()
            if not tiene_tabla:
                catalogo = seed_platos.cargar_catalogo(args.archivo)
                res = {
                    "insertados": len(catalogo),
                    "omitidos": 0,
                    "total": len(catalogo),
                    "dry_run": True,
                    "platos_insertados": [p["etiqueta"] for p in catalogo],
                    "platos_omitidos": [],
                }
            else:
                res = seed_platos.importar_catalogo_base(
                    conn,
                    ruta=args.archivo,
                    solo_faltantes=args.solo_faltantes,
                    dry_run=True,
                )
    finally:
        conn.close()

    modo = "[DRY-RUN] " if res["dry_run"] else ""
    print(
        f"{modo}Catálogo de platos procesado en {ruta_db}: "
        f"insertados={res['insertados']}, omitidos={res['omitidos']}, total={res['total']}"
    )
    if args.verbose or res["dry_run"]:
        if res["platos_insertados"]:
            print("  + Insertados:", ", ".join(res["platos_insertados"]))
        if res["platos_omitidos"]:
            print("  = Omitidos (ya existían):", ", ".join(res["platos_omitidos"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
