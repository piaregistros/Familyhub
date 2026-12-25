"""Rutinas por tipo de día, modo de día y migración 3 (fase 2)."""
import sqlite3

from app import db, reloj, reglas
from app.db import conectar, migrar, transaccion

from conftest import momento


def _tipos(conn):
    return {f["id"]: f["tipo_dia"] for f in conn.execute("SELECT id, tipo_dia FROM tarea")}


def test_semilla_marca_deberes_y_mochila_como_cole(conn):
    tipos = _tipos(conn)
    assert tipos["t-laura-deberes"] == "cole"
    assert tipos["t-laura-mochila"] == "cole"
    assert tipos["t-alvaro-deberes"] == "cole"
    assert tipos["t-laura-cama"] == "todos"
    assert conn.execute("PRAGMA user_version").fetchone()[0] == db.version_esquema() == 4


def test_migracion_3_desde_version_2(tmp_path, monkeypatch):
    ruta = str(tmp_path / "v2.db")
    monkeypatch.setenv("FAMILYHUB_DB", ruta)
    c = conectar(ruta)
    # esquema versión 2 tal cual estaba antes de la fase 2
    with transaccion(c):
        db._m1_inicial(c)
        db._m2_menu_y_compra(c)
        c.execute("PRAGMA user_version = 2")
        c.execute("INSERT INTO miembro (id, nombre, creado) VALUES ('laura', 'Laura', 'x')")
        for id_, titulo in (
            ("t-laura-deberes", "Deberes del cole"),
            ("t-laura-mochila", "Preparar la mochila para mañana"),
            ("t-otra", "DEBERES DEL COLE por la tarde"),
            ("t-laura-cama", "Hacer la cama"),
        ):
            c.execute(
                "INSERT INTO tarea (id, titulo, miembro_id, franja, creado) VALUES (?, ?, 'laura', 'tarde', 'x')",
                (id_, titulo),
            )
    assert "tipo_dia" not in db._columnas_de(c, "tarea")
    assert migrar(c) == db.version_esquema()
    assert migrar(c) == db.version_esquema()
    tipos = _tipos(c)
    assert tipos == {"t-laura-deberes": "cole", "t-laura-mochila": "cole", "t-otra": "cole", "t-laura-cama": "todos"}
    c.close()


def test_modo_auto_segun_dia_de_semana(conn):
    assert reglas.modo_dia(conn) == "auto"
    reloj.fijar(momento("2026-12-01 10:00"))  # martes
    assert reglas.tipo_dia_hoy(conn) == "cole"
    reloj.fijar(momento("2026-12-05 10:00"))  # sábado
    assert reglas.tipo_dia_hoy(conn) == "finde"
    reloj.fijar(momento("2026-12-06 23:30"))  # domingo, Día de la Constitución: festivo
    assert reglas.tipo_dia_hoy(conn) == "festivo"
    reloj.fijar(momento("2026-11-08 12:00"))  # domingo normal
    assert reglas.tipo_dia_hoy(conn) == "finde"


def test_modo_dia_api_pide_pin_y_cambia(cliente, adulto):
    e = cliente.get("/api/estado").json()
    assert e["modo_dia"] == "auto" and e["tipo_dia_hoy"] == "cole"
    from fastapi.testclient import TestClient
    from app.main import app

    with TestClient(app, headers={"x-familyhub": "1"}) as anonimo:
        assert anonimo.put("/api/modo-dia", json={"modo_dia": "festivo"}).status_code == 401
    assert adulto.put("/api/modo-dia", json={"modo_dia": "fiesta"}).status_code == 400
    r = adulto.put("/api/modo-dia", json={"modo_dia": "festivo"})
    assert r.status_code == 200 and r.json()["tipo_dia_hoy"] == "festivo"
    e = cliente.get("/api/estado").json()
    assert e["modo_dia"] == "festivo" and e["tipo_dia_hoy"] == "festivo"
    assert cliente.get("/api/pantalla").json()["tipo_dia_hoy"] == "festivo"


def _titulos(datos, miembro):
    r = next(x for x in datos["rutinas"] if x["id"] == miembro)
    return [t["titulo"] for t in r["tareas"]], r["total"]


def test_pantalla_filtra_rutinas_por_tipo_de_dia(adulto):
    titulos, total = _titulos(adulto.get("/api/pantalla").json(), "laura")
    assert "Deberes del cole" in titulos and total == 7
    adulto.put("/api/modo-dia", json={"modo_dia": "vacaciones"})
    datos = adulto.get("/api/pantalla").json()
    assert datos["modo_dia"] == "vacaciones" and datos["tipo_dia_hoy"] == "vacaciones"
    titulos, total = _titulos(datos, "laura")
    assert "Deberes del cole" not in titulos and "Preparar la mochila para mañana" not in titulos
    assert total == 5
    laura = next(x for x in datos["rutinas"] if x["id"] == "laura")
    assert "puntos" in laura and laura["hechas"] == 0
    assert isinstance(datos["eventos"], list) and isinstance(datos["desayunos"], list)


def test_tareas_con_tipo_dia_y_descanso(adulto):
    r = adulto.post("/api/tareas", json={"titulo": "Paseo en bici", "miembro_id": "laura", "franja": "tarde", "puntos": 5, "tipo_dia": "descanso"})
    assert r.status_code == 200, r.text
    id_ = r.json()["id"]
    tareas = {t["id"]: t for t in adulto.get("/api/estado").json()["tareas"]}
    assert tareas[id_]["tipo_dia"] == "descanso"
    assert "Paseo en bici" not in _titulos(adulto.get("/api/pantalla").json(), "laura")[0]
    assert adulto.put(f"/api/tareas/{id_}", json={"tipo_dia": "finde"}).status_code == 400
    # editar sin tipo_dia lo conserva
    assert adulto.put(f"/api/tareas/{id_}", json={"puntos": 6}).status_code == 200
    assert {t["id"]: t for t in adulto.get("/api/estado").json()["tareas"]}[id_]["tipo_dia"] == "descanso"
    adulto.put("/api/modo-dia", json={"modo_dia": "finde"})
    assert "Paseo en bici" in _titulos(adulto.get("/api/pantalla").json(), "laura")[0]
    assert adulto.post("/api/tareas", json={"titulo": "X", "miembro_id": "laura", "tipo_dia": "raro"}).status_code == 400


def test_exportar_importar_conserva_tipo_dia_y_modo(adulto, conn):
    from app import copias

    adulto.put("/api/modo-dia", json={"modo_dia": "festivo"})
    copia = copias.exportar(conn)
    assert copia["meta"]["modo_dia"] == "festivo"
    assert any(t["tipo_dia"] == "cole" for t in copia["datos"]["tarea"])
    adulto.put("/api/modo-dia", json={"modo_dia": "cole"})
    with transaccion(conn):
        copias.importar(conn, copia)
    assert reglas.modo_dia(conn) == "festivo"
    assert _tipos(conn)["t-laura-deberes"] == "cole"

    # copia antigua sin tipo_dia: se vuelven a marcar las escolares
    for t in copia["datos"]["tarea"]:
        t.pop("tipo_dia", None)
    copia["meta"].pop("modo_dia", None)
    with transaccion(conn):
        copias.importar(conn, copia)
    assert _tipos(conn)["t-alvaro-mochila"] == "cole"
