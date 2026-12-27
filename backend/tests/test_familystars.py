"""FamilyStars (Fase 0): estrellas separadas por niño, meta editable por adultos y Happy Rush."""

from app import copias, db, familystars, reloj
from app.db import conectar, migrar, transaccion
from app.estado import estado

from conftest import PIN, momento


def saldos(cliente):
    return {m["id"]: m["puntos"] for m in cliente.get("/api/estado").json()["miembros"]}


def metas(cliente):
    return {e["miembro_id"]: e for e in cliente.get("/api/estado").json()["estrellas"]}


def entrar(cliente):
    assert cliente.post("/api/adulto", json={"pin": PIN}).status_code == 200


# ------------------------------------------------------------------ metas separadas

def test_meta_inicial_por_nino_separada(cliente):
    m = metas(cliente)
    assert set(m) == {"laura", "alvaro"}
    for e in m.values():
        assert e["meta"] == 30 and e["plan"] == "Eliges el plan del finde"
        assert e["estrellas"] == 0 and e["faltan"] == 30
    assert m["laura"]["recompensa_id"] != m["alvaro"]["recompensa_id"]


def test_editar_meta_pide_pin_y_es_por_nino(cliente):
    assert cliente.put("/api/estrellas/laura", json={"meta": 40}).status_code == 401
    assert cliente.post("/api/estrellas/laura/canjear").status_code == 401
    entrar(cliente)
    r = cliente.put("/api/estrellas/laura", json={"plan": "Elegir la peli", "meta": 12})
    assert r.status_code == 200, r.text
    m = metas(cliente)
    assert m["laura"]["plan"] == "Elegir la peli" and m["laura"]["meta"] == 12
    assert m["alvaro"]["plan"] == "Eliges el plan del finde" and m["alvaro"]["meta"] == 30
    assert cliente.put("/api/estrellas/laura", json={"meta": 0}).status_code == 400
    assert cliente.put("/api/estrellas/laura", json={"plan": "  "}).status_code == 400
    assert cliente.put("/api/estrellas/pablo", json={"meta": 5}).status_code == 400


def test_canje_descuenta_solo_de_ese_nino_y_registra(adulto):
    adulto.post("/api/movimientos", json={"miembro_id": "laura", "puntos": 35, "nota": "prueba"})
    adulto.post("/api/movimientos", json={"miembro_id": "alvaro", "puntos": 20, "nota": "prueba"})
    m = metas(adulto)
    assert m["laura"]["puede_canjear"] and m["laura"]["progreso"] == 100
    assert not m["alvaro"]["puede_canjear"] and m["alvaro"]["faltan"] == 10
    r = adulto.post("/api/estrellas/laura/canjear")
    assert r.status_code == 200 and r.json()["saldo"] == 5
    s = saldos(adulto)
    assert s["laura"] == 5 and s["alvaro"] == 20
    canjes = adulto.get("/api/canjes").json()
    assert canjes[0]["miembro_id"] == "laura" and canjes[0]["coste"] == 30
    mov = adulto.get("/api/movimientos?miembro_id=laura").json()
    assert mov[0]["tipo"] == "canje" and mov[0]["puntos"] == -30
    # Álvaro no llega: no se descuenta nada
    assert adulto.post("/api/estrellas/alvaro/canjear").status_code == 409
    assert saldos(adulto)["alvaro"] == 20


def test_nino_nuevo_estrena_meta(adulto):
    r = adulto.post("/api/miembros", json={"nombre": "Nerea", "rol": "nino"})
    assert r.status_code == 200
    nuevo = r.json()["id"]
    assert metas(adulto)[nuevo]["meta"] == 30


# ------------------------------------------------------------------ Happy Rush

def test_happy_rush_cuatro_personas_editables_con_pin(cliente):
    rush = cliente.get("/api/estado").json()["happy_rush"]
    assert [p["nombre"] for p in rush["personas"]] == ["Laura", "Álvaro", "Pablo", "Estefi"]
    assert rush["estado"] == "inactivo" and rush["restante_s"] == 600 and rush["bloque"] == "comida"
    assert cliente.put("/api/happy-rush/tareas", json={"tareas": {"laura": "Mesa"}}).status_code == 401
    entrar(cliente)
    r = cliente.put("/api/happy-rush/tareas", json={"tareas": {"laura": "Mesa", "alvaro": "Suelo", "pablo": "Cocina", "estefi": "Encimera"}})
    assert r.status_code == 200, r.text
    tareas = {p["clave"]: p["tarea"] for p in cliente.get("/api/estado").json()["happy_rush"]["personas"]}
    assert tareas == {"laura": "Mesa", "alvaro": "Suelo", "pablo": "Cocina", "estefi": "Encimera"}
    assert cliente.put("/api/happy-rush/tareas", json={"tareas": {"laura": ""}}).status_code == 400
    assert cliente.put("/api/happy-rush/tareas", json={"tareas": {"otro": "x"}}).status_code == 404


def test_completar_a_tiempo_da_una_estrella_solo_a_ninos_una_vez_por_comida(cliente):
    antes = saldos(cliente)
    assert cliente.post("/api/happy-rush/empezar").status_code == 200
    rush = cliente.get("/api/estado").json()["happy_rush"]
    assert rush["estado"] == "en_curso" and 590 <= rush["restante_s"] <= 600
    assert cliente.post("/api/happy-rush/empezar").status_code == 409
    reloj.fijar(momento("2026-12-01 10:07"))
    r = cliente.post("/api/happy-rush/completar")
    assert r.status_code == 200, r.text
    datos = r.json()["happy_rush"]
    assert datos["a_tiempo"] and sorted(datos["premiados"]) == ["alvaro", "laura"]
    assert datos["estado"] == "completado" and datos["premiado_bloque"]
    despues = saldos(cliente)
    assert despues["laura"] == antes["laura"] + 1 and despues["alvaro"] == antes["alvaro"] + 1
    assert despues["pablo"] == antes["pablo"]
    mov = cliente.get("/api/movimientos?miembro_id=laura").json()
    assert mov[0]["puntos"] == 1 and mov[0]["ref"] == "happy_rush:2026-12-01:comida"

    # Repetir en la misma comida no da más estrellas (sin farmeo).
    cliente.post("/api/happy-rush/empezar")
    r = cliente.post("/api/happy-rush/completar")
    assert r.json()["happy_rush"]["premiados"] == []
    assert saldos(cliente) == despues

    # En la cena del mismo día vuelve a haber +1 por niño.
    reloj.fijar(momento("2026-12-01 20:30"))
    assert cliente.get("/api/estado").json()["happy_rush"]["estado"] == "inactivo"
    cliente.post("/api/happy-rush/empezar")
    r = cliente.post("/api/happy-rush/completar")
    assert sorted(r.json()["happy_rush"]["premiados"]) == ["alvaro", "laura"]
    assert saldos(cliente)["laura"] == despues["laura"] + 1


def test_fuera_de_tiempo_o_reinicio_no_resta(cliente):
    antes = saldos(cliente)
    cliente.post("/api/happy-rush/empezar")
    reloj.fijar(momento("2026-12-01 10:11"))
    rush = cliente.get("/api/estado").json()["happy_rush"]
    assert rush["estado"] == "expirado" and rush["restante_s"] == 0
    r = cliente.post("/api/happy-rush/completar")
    assert r.status_code == 200 and r.json()["happy_rush"]["a_tiempo"] is False
    assert r.json()["happy_rush"]["estado"] == "expirado"
    assert saldos(cliente) == antes

    cliente.post("/api/happy-rush/empezar")
    reloj.fijar(momento("2026-12-01 10:25"))
    r = cliente.post("/api/happy-rush/completar")
    assert r.status_code == 200 and r.json()["happy_rush"]["a_tiempo"] is False
    assert saldos(cliente) == antes

    cliente.post("/api/happy-rush/empezar")
    r = cliente.post("/api/happy-rush/reiniciar")
    assert r.status_code == 200 and r.json()["happy_rush"]["estado"] == "inactivo"
    assert saldos(cliente) == antes
    assert cliente.post("/api/happy-rush/completar").status_code == 409


def test_pantalla_incluye_estrellas_y_rush(cliente):
    d = cliente.get("/api/pantalla").json()
    assert {e["miembro_id"] for e in d["estrellas"]} == {"laura", "alvaro"}
    assert len(d["happy_rush"]["personas"]) == 4


# ------------------------------------------------------------------ migración sobre base existente

def test_migracion_5_sobre_base_v4_conserva_datos(tmp_path, monkeypatch):
    ruta = str(tmp_path / "v4.db")
    monkeypatch.setenv("FAMILYHUB_DB", ruta)
    c = conectar(ruta)
    # Construye una base en versión 4 con datos, como producción antes de FamilyStars.
    todas = list(db.MIGRACIONES)
    monkeypatch.setattr(db, "MIGRACIONES", todas[:4])
    assert migrar(c) == 4
    from app.semilla import sembrar_si_vacia

    with transaccion(c):
        sembrar_si_vacia(c, "real")
        c.execute("INSERT INTO movimiento (miembro_id, puntos, tipo, nota, fecha, creado) VALUES ('laura', 7, 'ajuste', 'previo', '2026-11-30', 'x')")
    monkeypatch.setattr(db, "MIGRACIONES", todas)
    assert migrar(c) == 5
    assert migrar(c) == 5
    assert c.execute("SELECT SUM(puntos) FROM movimiento WHERE miembro_id = 'laura'").fetchone()[0] == 7
    filas = {f["miembro_id"]: f for f in familystars.metas(c)}
    assert filas["laura"]["estrellas"] == 7 and filas["laura"]["meta"] == 30
    assert len(familystars.personas_rush(c)) == 4
    assert c.execute("SELECT COUNT(*) FROM tarea").fetchone()[0] == 14
    c.close()


def test_copia_antigua_sin_familystars_se_importa(conn):
    copia = copias.exportar(conn)
    for t in ("estrella_meta", "happy_rush_persona", "happy_rush_sesion", "happy_rush_premio"):
        copia["datos"].pop(t)
    copia["datos"]["recompensa"] = [r for r in copia["datos"]["recompensa"] if not r["id"].startswith("r-meta-")]
    copia["version_esquema"] = 4
    with transaccion(conn):
        copias.importar(conn, copia)
    assert set(familystars.metas(conn)[i]["miembro_id"] for i in range(2)) == {"laura", "alvaro"}
    assert len(familystars.personas_rush(conn)) == 4
    copia2 = copias.exportar(conn)
    with transaccion(conn):
        copias.importar(conn, copia2)
    assert len(familystars.metas(conn)) == 2

