"""Tests del catálogo inicial editable de platos españoles, importador idempotente, CLI y endpoint API."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from app import ia_menu, menu, seed_platos
from app.db import conectar, migrar, revision, transaccion

SCRIPT_CLI = Path(__file__).resolve().parent.parent / "scripts" / "seed_platos.py"


def test_integridad_json_catalogo_platos():
    ruta = seed_platos.RUTA_CATALOGO_POR_DEFECTO
    assert ruta.is_file()
    crudo = json.loads(ruta.read_text(encoding="utf-8"))
    assert isinstance(crudo, dict) and isinstance(crudo.get("platos"), list)
    platos_crudos = crudo["platos"]
    assert 38 <= len(platos_crudos) <= 45
    assert len(platos_crudos) == 40

    almuerzos = [p for p in platos_crudos if "almuerzo" in p["tipos"]]
    comidas = [p for p in platos_crudos if "comida" in p["tipos"]]
    cenas = [p for p in platos_crudos if "cena" in p["tipos"]]
    assert len(almuerzos) >= 8
    assert len(comidas) >= 16
    assert len(cenas) >= 14
    assert any(p["rapido"] for p in platos_crudos)
    assert any(not p["rapido"] for p in platos_crudos)

    # Validar estructura cruda de ingredientes (nombre, cantidad, unidad, categoria)
    for plato in platos_crudos:
        assert plato["etiqueta"].strip()
        assert plato["icono"].strip()
        assert plato["categoria"] in menu.IDS_CATEGORIA
        assert len(plato["ingredientes"]) >= 2
        for ing in plato["ingredientes"]:
            assert ing["nombre"].strip()
            assert str(ing["cantidad"]).strip()
            assert str(ing["unidad"]).strip()
            assert ing["categoria"] in menu.IDS_CATEGORIA

    # Validar también la carga normalizada del módulo
    cargados = seed_platos.cargar_catalogo()
    assert len(cargados) == 40
    assert all(p["ingredientes"] for p in cargados)


def test_importador_idempotente_y_respeta_ediciones_previas(tmp_path):
    ruta_db = str(tmp_path / "catalogo.db")
    conn = conectar(ruta_db)
    try:
        migrar(conn)
        # Dejar catálogo vacío y añadir un plato editado por la familia con distinta capitalización/tildes
        with transaccion(conn):
            conn.execute("DELETE FROM opcion_cena")
            pid = menu.guardar_plato(
                conn,
                None,
                {
                    "etiqueta": "  macarrones  a la BOLONESA ",
                    "icono": "⭐",
                    "tipos": ["comida", "cena"],
                    "rapido": False,
                    "ingredientes": [{"nombre": "Pasta integral", "cantidad": "500 g", "categoria": "despensa"}],
                },
            )
        rev_antes = revision(conn)

        # Dry-run no toca BD ni revisión
        dry = seed_platos.importar_catalogo_base(conn, dry_run=True)
        assert dry["dry_run"] is True
        assert dry["insertados"] == 39
        assert dry["omitidos"] == 1
        assert dry["total"] == 40
        assert revision(conn) == rev_antes
        assert len(menu.platos(conn)) == 1

        # Primera pasada real: inserta 39, omite el editado
        with transaccion(conn):
            res1 = seed_platos.importar_catalogo_base(conn)
        assert res1["insertados"] == 39
        assert res1["omitidos"] == 1
        assert res1["total"] == 40
        rev_despues = revision(conn)
        assert rev_despues == rev_antes + 1
        assert len(menu.platos(conn)) == 40

        # Comprobar que la edición previa de la familia sigue intacta
        editado = next(p for p in menu.platos(conn) if p["id"] == pid)
        assert editado["icono"] == "⭐"
        assert editado["rapido"] is False
        assert editado["ingredientes"] == [{"nombre": "Pasta integral", "cantidad": "500 g", "categoria": "despensa"}]

        # Segunda pasada: 0 insertados, 40 omitidos, revisión intacta
        with transaccion(conn):
            res2 = seed_platos.importar_catalogo_base(conn)
        assert res2["insertados"] == 0
        assert res2["omitidos"] == 40
        assert res2["total"] == 40
        assert revision(conn) == rev_despues
    finally:
        conn.close()


def test_compatibilidad_con_generador_menu_y_lista_compra(conn):
    with transaccion(conn):
        res = seed_platos.importar_catalogo_base(conn)
    assert res["total"] == 40
    assert res["insertados"] > 0

    # El planificador de menú semanal funciona con el catálogo ampliado
    propuesta = ia_menu.proponer(conn, "2026-12-14")
    assert propuesta["lunes"] == "2026-12-14"
    assert len(propuesta["dias"]) == 7
    assert any(d.get("almuerzo") for d in propuesta["dias"])
    assert any(d.get("comida") for d in propuesta["dias"])
    assert all(d.get("cena") for d in propuesta["dias"])

    with transaccion(conn):
        aplicado = ia_menu.aplicar(conn, propuesta)
    assert aplicado["aplicados"] >= 14

    # La lista de la compra agrupa ingredientes del catálogo con categorías válidas
    compra = menu.lista_compra(conn, "2026-12-14")
    assert compra["total"] > 0
    assert compra["pendientes"] == compra["total"]
    categorias_validas = set(menu.IDS_CATEGORIA)
    for art in compra["articulos"]:
        assert art["categoria"] in categorias_validas
        assert art["nombre"]
        assert art["platos"]


def test_endpoint_importar_catalogo_base_requiere_adulto(cliente):
    r_sin_pin = cliente.post("/api/platos/importar-catalogo-base")
    assert r_sin_pin.status_code == 401


def test_endpoint_importar_catalogo_base(adulto):

    # Primera llamada con adulto: en semilla real ya existen 3 almuerzos con mismo nombre
    r1 = adulto.post("/api/platos/importar-catalogo-base")
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    assert d1["ok"] is True
    assert d1["total"] == 40
    assert d1["insertados"] + d1["omitidos"] == 40
    assert d1["insertados"] == 37
    assert d1["omitidos"] == 3

    # Segunda llamada: completamente idempotente
    r2 = adulto.post("/api/platos/importar-catalogo-base")
    assert r2.status_code == 200, r2.text
    d2 = r2.json()
    assert d2["ok"] is True
    assert d2["insertados"] == 0
    assert d2["omitidos"] == 40
    assert d2["total"] == 40


def test_cli_seed_platos_dry_run_y_real(tmp_path):
    ruta_db = str(tmp_path / "cli.db")
    # Inicializar BD vacía con migraciones
    conn = conectar(ruta_db)
    try:
        migrar(conn)
    finally:
        conn.close()

    # Dry-run
    p_dry = subprocess.run(
        [sys.executable, str(SCRIPT_CLI), "--db", ruta_db, "--dry-run"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert p_dry.returncode == 0, p_dry.stderr
    assert "[DRY-RUN]" in p_dry.stdout
    assert "total=40" in p_dry.stdout

    # Primera ejecución real
    p1 = subprocess.run(
        [sys.executable, str(SCRIPT_CLI), "--db", ruta_db, "--solo-faltantes"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert p1.returncode == 0, p1.stderr
    assert "insertados=37" in p1.stdout
    assert "omitidos=3" in p1.stdout
    assert "total=40" in p1.stdout

    # Segunda ejecución real: 0 insertados
    p2 = subprocess.run(
        [sys.executable, str(SCRIPT_CLI), "--db", ruta_db],
        capture_output=True,
        text=True,
        check=False,
    )
    assert p2.returncode == 0, p2.stderr
    assert "insertados=0" in p2.stdout
    assert "omitidos=40" in p2.stdout
