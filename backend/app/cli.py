"""Utilidades de línea de órdenes.

    python -m app.cli pin            # pide y guarda un PIN de adulto nuevo
    python -m app.cli copia DESTINO  # copia de seguridad consistente (SQLite + JSON) en la carpeta DESTINO
    python -m app.cli migrar         # aplica migraciones pendientes
"""
from __future__ import annotations

import getpass
import json
import sqlite3
import sys
from pathlib import Path

from . import auth, config, copias, reloj
from .db import conectar, migrar, transaccion


def _pin() -> int:
    nuevo = getpass.getpass("PIN de adulto nuevo (4-8 cifras): ").strip()
    if nuevo != getpass.getpass("Repite el PIN: ").strip():
        print("Los PIN no coinciden", file=sys.stderr)
        return 1
    conn = conectar()
    migrar(conn)
    try:
        with transaccion(conn):
            auth.establecer_pin(conn, nuevo)
    except auth.PinError as exc:
        print(exc.mensaje, file=sys.stderr)
        return 1
    print("PIN guardado. Las sesiones de adulto abiertas se han cerrado.")
    return 0


def _copia(destino: str) -> int:
    carpeta = Path(destino)
    carpeta.mkdir(parents=True, exist_ok=True)
    marca = reloj.ahora().strftime("%Y%m%d-%H%M%S")
    origen = conectar()
    try:
        migrar(origen)
        db_destino = carpeta / f"familyhub-{marca}.db"
        copia = sqlite3.connect(db_destino)
        with copia:
            origen.backup(copia)
        copia.close()
        json_destino = carpeta / f"familyhub-{marca}.json"
        json_destino.write_text(json.dumps(copias.exportar(origen), ensure_ascii=False, indent=1), encoding="utf-8")
    finally:
        origen.close()
    print(db_destino)
    print(json_destino)
    return 0


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    orden = argv[0]
    if orden == "pin":
        return _pin()
    if orden == "copia" and len(argv) == 2:
        return _copia(argv[1])
    if orden == "migrar":
        conn = conectar()
        print(f"Esquema en versión {migrar(conn)} ({config.db_path()})")
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
