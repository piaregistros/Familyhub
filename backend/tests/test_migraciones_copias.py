"""Esquema versionado, migraciones idempotentes, exportar/importar y datos antiguos del navegador."""
import json
import sqlite3

import pytest

from app import copias, db, reglas
from app.db import conectar, migrar, transaccion, version_esquema
from app.estado import estado
from app.semilla import sembrar_si_vacia


def test_migrar_es_idempotente(conn):
    v = version_esquema()
    assert migrar(conn) == v
    assert migrar(conn) == v
    assert conn.execute("PRAGMA user_version").fetchone()[0] == v


def test_migracion_nueva_conserva_datos(conn, monkeypatch):
    with transaccion(conn):
        reglas.marcar_tarea(conn, "t-laura-cama", True)

    def m_extra(c):
        columnas = [f[1] for f in c.execute("PRAGMA table_info(miembro)")]
        if "apodo" not in columnas:
            c.execute("ALTER TABLE miembro ADD COLUMN apodo TEXT")

    monkeypatch.setattr(db, "MIGRACIONES", [*db.MIGRACIONES, m_extra])
    assert migrar(conn) == len(db.MIGRACIONES)
    assert migrar(conn) == len(db.MIGRACIONES)
    assert reglas.saldo(conn, "laura") == 10


def test_migracion_que_falla_no_deja_nada_a_medias(conn, monkeypatch):
    antes = conn.execute("PRAGMA user_version").fetchone()[0]

    def rota(c):
        c.execute("CREATE TABLE temporal (x)")
        raise RuntimeError("fallo")

    monkeypatch.setattr(db, "MIGRACIONES", [*db.MIGRACIONES, rota])
    with pytest.raises(RuntimeError):
        migrar(conn)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == antes
    assert not conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'temporal'").fetchone()


def test_semilla_solo_una_vez(conn):
    with transaccion(conn):
        assert sembrar_si_vacia(conn, "real") is False
    assert conn.execute("SELECT COUNT(*) FROM miembro").fetchone()[0] == 3


def test_semilla_demo(tmp_path, monkeypatch):
    c = conectar(str(tmp_path / "demo.db"))
    migrar(c)
    with transaccion(c):
        sembrar_si_vacia(c, "demo")
    assert len(estado(c)["miembros"]) == 4 and sum(reglas.saldos(c).values()) == 145


def test_exportar_importar_ida_y_vuelta(conn):
    with transaccion(conn):
        reglas.marcar_tarea(conn, "t-laura-cama", True)
        reglas.ajustar_puntos(conn, "alvaro", 70, "Regalo")
        reglas.canjear(conn, "r-helado", "alvaro")
        reglas.crear_evento(conn, {"titulo": "Dentista", "fecha": "2026-12-03"})
        reglas.guardar_disposicion(conn, {"columnas": 1})
    copia = json.loads(json.dumps(copias.exportar(conn)))
    assert copia["version_esquema"] == version_esquema()
    assert "pin_hash" not in json.dumps(copia)
    antes = estado(conn)

    with transaccion(conn):
        reglas.ajustar_puntos(conn, "laura", 999, "se perderá")
    with transaccion(conn):
        copias.importar(conn, copia)
    despues = estado(conn)
    for clave in ("miembros", "tareas", "recompensas", "eventos", "disposicion"):
        assert despues[clave] == antes[clave], clave
    # el libro sigue protegido tras restaurar
    with pytest.raises(sqlite3.DatabaseError):
        conn.execute("DELETE FROM movimiento")


def test_importar_rechaza_versiones_futuras_y_basura(conn):
    with pytest.raises(reglas.ErrorRegla):
        copias.importar(conn, {"formato": "otro"})
    copia = copias.exportar(conn)
    copia["version_esquema"] = version_esquema() + 1
    with pytest.raises(reglas.ErrorRegla):
        with transaccion(conn):
            copias.importar(conn, copia)


def test_importar_incoherente_no_rompe_nada(conn):
    copia = copias.exportar(conn)
    copia["datos"]["tarea"].append({"id": "x", "titulo": "Huérfana", "miembro_id": "nadie", "franja": "manana", "creado": "x"})
    with pytest.raises(reglas.ErrorRegla):
        with transaccion(conn):
            copias.importar(conn, copia)
    assert len(estado(conn)["miembros"]) == 3


NAVEGADOR = {
    "familyHub_members": [
        {"id": "m1", "name": "Papá", "color": "bg-blue-500", "avatar": "👨🏻", "points": 120},
        {"id": "m3", "name": "Laura", "color": "bg-purple-500", "avatar": "👧🏻", "points": 85},
        {"id": "m4", "name": "Alvaro", "color": "bg-amber-500", "avatar": "👦🏻", "points": 0},
    ],
    "familyHub_chores": [
        {"id": "c1", "title": "Hacer la cama", "memberId": "m3", "timeOfDay": "morning", "points": 10, "completed": True, "recurring": True},
        {"id": "c4", "title": "Recoger juguetes", "memberId": "m4", "timeOfDay": "afternoon", "points": 15, "completed": False, "recurring": True},
        {"id": "cx", "title": "Huérfana", "memberId": "m9", "timeOfDay": "evening", "points": 5, "completed": False, "recurring": True},
    ],
    "familyHub_rewards": [{"id": "r1", "title": "Tablet", "costPoints": 50, "icon": "🎮", "available": False}],
    "familyHub_events": [
        {"id": "e1", "title": "Natación", "memberId": "m3", "date": "Hoy", "startTime": "17:30", "endTime": "18:30"},
        {"id": "e2", "title": "Cole", "memberId": "m4", "date": "el jueves", "startTime": "09:00", "endTime": "14:00"},
    ],
    "familyHub_breakfast_options": [
        {"id": "b-pavo-queso", "label": "Tostada pavo y queso", "icon": "🥪", "isDefault": True},
        {"id": "b-cereales", "label": "Cereales", "icon": "🥣"},
    ],
    "familyHub_dinner_options": [{"id": "pasta", "label": "Pasta", "icon": "🍝"}],
    "familyHub_breakfast_selections": {"m3": "b-cereales", "m4": "b-pavo-queso"},
    "familyHub_dinner_plan": {"fri": "pasta", "xxx": "pasta"},
    "familyHub_dashboard_layout": {"columns": 1, "visible": {"chores": True, "agenda": False}, "order": ["agenda", "chores"]},
}


def test_importar_datos_del_navegador(conn):
    copia = copias.convertir_navegador(NAVEGADOR)
    with transaccion(conn):
        copias.importar(conn, copia)
    e = estado(conn)
    assert [m["nombre"] for m in e["miembros"]] == ["Papá", "Laura", "Alvaro"]
    assert {m["id"]: m["puntos"] for m in e["miembros"]} == {"m1": 120, "m3": 85, "m4": 0}
    assert {m["id"]: m["rol"] for m in e["miembros"]} == {"m1": "adulto", "m3": "nino", "m4": "nino"}
    cama = next(t for t in e["tareas"] if t["id"] == "c1")
    assert cama["hecha"] is True and cama["franja"] == "manana"
    assert "cx" not in {t["id"] for t in e["tareas"]}
    # desmarcar una tarea importada no quita puntos (ya venían en el saldo)
    with transaccion(conn):
        reglas.marcar_tarea(conn, "c1", False)
    assert reglas.saldo(conn, "m3") == 85
    eventos = {x["id"]: x for x in e["eventos"]}
    assert eventos["e1"]["fecha"] == "2026-12-01"
    assert eventos["e2"]["fecha"] == "2026-12-01" and "el jueves" in eventos["e2"]["nota"]
    assert e["desayunos"] == {"m3": "b-cereales", "m4": "b-pavo-queso"}
    assert e["cenas"] == {"2026-12-04": "pasta"}
    assert e["disposicion"]["columnas"] == 1 and e["disposicion"]["orden"][0] == "agenda"
    assert e["disposicion"]["visibles"]["agenda"] is False


def test_importar_navegador_por_api_pide_pin(cliente):
    assert cliente.post("/api/importar-navegador", json=NAVEGADOR).status_code == 401


def test_importar_navegador_vacio(conn):
    with pytest.raises(reglas.ErrorRegla):
        copias.convertir_navegador({})


def test_copia_cli(tmp_path, conn):
    from app import cli

    assert cli.main(["copia", str(tmp_path / "copias")]) == 0
    ficheros = sorted(p.suffix for p in (tmp_path / "copias").iterdir())
    assert ficheros == [".db", ".json"]
    db_copia = next((tmp_path / "copias").glob("*.db"))
    c = sqlite3.connect(db_copia)
    assert c.execute("SELECT COUNT(*) FROM miembro").fetchone()[0] == 3
