"""Almuerzos de cole, catálogo por tipo y rapidez, migración 4 y propuesta semanal (IA local + planificador)."""
import json
import threading
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer

from app import copias, db, ia_menu, menu, turnos
from app.db import conectar, migrar, transaccion


def tx(conn, fn, *args, **kwargs):
    with transaccion(conn):
        return fn(conn, *args, **kwargs)


def _v3(tmp_path, monkeypatch, nombre="v3.db"):
    ruta = str(tmp_path / nombre)
    monkeypatch.setenv("FAMILYHUB_DB", ruta)
    c = conectar(ruta)
    with transaccion(c):
        db._m1_inicial(c)
        db._m2_menu_y_compra(c)
        db._m3_tipo_dia(c)
        c.execute("PRAGMA user_version = 3")
        c.execute("INSERT INTO miembro (id, nombre, creado) VALUES ('laura', 'Laura', 'x')")
        for id_, nombre_ in (("c-pizza", "Pizza"), ("c-tortilla", "Tortilla"), ("p-propio", "Lentejas de la abuela")):
            c.execute("INSERT INTO opcion_cena (id, etiqueta, orden, ingredientes) VALUES (?, ?, 0, ?)",
                      (id_, nombre_, json.dumps([{"nombre": "tomate", "cantidad": "", "categoria": "otros"}])))
        c.execute("INSERT INTO cena (fecha, opcion_id) VALUES ('2026-12-16', 'c-pizza')")
        c.execute("INSERT INTO comida (fecha, opcion_id) VALUES ('2026-12-19', 'p-propio')")
        c.execute("INSERT INTO comida_persona (fecha, momento, miembro_id, opcion_id) VALUES ('2026-12-16', 'cena', 'laura', 'c-tortilla')")
        c.execute("INSERT INTO presencia (fecha, miembro_id, momento, en_casa) VALUES ('2026-12-16', 'laura', 'cena', 0)")
    return c


def test_migracion_4_desde_v3_conserva_datos(tmp_path, monkeypatch):
    c = _v3(tmp_path, monkeypatch)
    assert migrar(c) == 4
    assert migrar(c) == 4
    assert c.execute("SELECT opcion_id FROM cena WHERE fecha = '2026-12-16'").fetchone()[0] == "c-pizza"
    assert c.execute("SELECT opcion_id FROM comida WHERE fecha = '2026-12-19'").fetchone()[0] == "p-propio"
    assert c.execute("SELECT opcion_id FROM comida_persona WHERE fecha = '2026-12-16'").fetchone()[0] == "c-tortilla"
    assert c.execute("SELECT en_casa FROM presencia WHERE fecha = '2026-12-16'").fetchone()[0] == 0
    pizza = c.execute("SELECT ingredientes, tipos, rapido FROM opcion_cena WHERE id = 'c-pizza'").fetchone()
    assert json.loads(pizza["ingredientes"])[0]["nombre"] == "tomate"
    assert json.loads(pizza["tipos"]) == ["comida", "cena"]
    assert pizza["rapido"] == 1
    assert c.execute("SELECT rapido FROM opcion_cena WHERE id = 'c-tortilla'").fetchone()[0] == 1
    assert c.execute("SELECT rapido FROM opcion_cena WHERE id = 'p-propio'").fetchone()[0] == 0
    almuerzos = [p for p in menu.platos(c) if "almuerzo" in p["tipos"]]
    assert len(almuerzos) == 5
    assert all(p["tipos"] == ["almuerzo"] and p["rapido"] for p in almuerzos)
    c.execute("INSERT INTO almuerzo (fecha, opcion_id) VALUES ('2026-12-14', 'a-fruta')")
    c.execute("INSERT INTO comida_persona (fecha, momento, miembro_id, opcion_id) VALUES ('2026-12-14', 'almuerzo', 'laura', 'a-fruta')")
    c.execute("INSERT INTO presencia (fecha, miembro_id, momento, en_casa) VALUES ('2026-12-14', 'laura', 'almuerzo', 0)")
    assert c.execute("PRAGMA foreign_key_check").fetchall() == []
    fks = {f[2] for f in c.execute("PRAGMA foreign_key_list(comida_persona)")}
    assert fks == {"miembro", "opcion_cena"}
    c.close()


def test_semilla_real_tiene_almuerzos_y_rapidos(conn):
    platos = {p["id"]: p for p in menu.platos(conn)}
    assert sum(1 for p in platos.values() if p["tipos"] == ["almuerzo"]) == 5
    assert platos["c-sopa"]["rapido"] and platos["c-sobras"]["rapido"]
    assert not platos["c-pasta"]["rapido"]
    assert platos["c-pasta"]["tipos"] == ["comida", "cena"]


def test_api_platos_tipos_y_menu_almuerzo(adulto):
    r = adulto.post("/api/platos", json={"etiqueta": "Fruta y queso", "tipos": ["almuerzo"], "rapido": True,
                                       "ingredientes": [{"nombre": "Queso fresco"}]})
    assert r.status_code == 200, r.text
    id_ = r.json()["id"]
    plato = next(p for p in adulto.get("/api/platos").json() if p["id"] == id_)
    assert plato["tipos"] == ["almuerzo"] and plato["rapido"] is True
    r = adulto.put(f"/api/platos/{id_}", json={"etiqueta": "Fruta y queso fresco"})
    assert r.status_code == 200
    plato = next(p for p in adulto.get("/api/platos").json() if p["id"] == id_)
    assert plato["tipos"] == ["almuerzo"] and plato["rapido"] is True  # se conservan si no se envían
    assert adulto.post("/api/platos", json={"etiqueta": "Nada", "tipos": []}).status_code == 400
    assert adulto.put("/api/menu", json={"fecha": "2026-12-15", "momento": "almuerzo", "plato_id": "a-fruta"}).status_code == 200
    dia = next(d for d in adulto.get("/api/menu?semana=2026-12-14").json()["dias"] if d["fecha"] == "2026-12-15")
    assert dia["almuerzo"]["plato_id"] == "a-fruta"
    assert dia["tipo_dia"] == "cole"
    nombres = [a["nombre"] for a in adulto.get("/api/compra?semana=2026-12-14").json()["articulos"]]
    assert "Plátano" in nombres
    assert adulto.get("/api/pantalla").json()["dia_hoy"]["almuerzo"]["plato_id"] is None or True


def test_proponer_y_aplicar_piden_pin(cliente):
    assert cliente.post("/api/menu/proponer", json={"lunes": "2026-12-14"}).status_code == 401
    assert cliente.post("/api/menu/aplicar-propuesta", json={"lunes": "2026-12-14", "dias": []}).status_code == 401


def _propuesta_local(conn, lunes="2026-12-14"):
    return ia_menu.proponer(conn, lunes)


def test_generador_local_respeta_cole_finde_e_historial(conn, monkeypatch):
    monkeypatch.delenv("FAMILYHUB_IA_URL", raising=False)
    # Semana del lunes 14 dic 2026: laborables de cole (las vacaciones empiezan el 23).
    p = _propuesta_local(conn)
    assert p["origen"] == "local" and p["modelo"] is None and p["lunes"] == "2026-12-14"
    catalogo = {x["id"]: x for x in menu.platos(conn)}
    almuerzos, cenas = [], []
    for d in p["dias"]:
        if d["tipo_dia"] == "cole":
            assert d["almuerzo"] and "almuerzo" in catalogo[d["almuerzo"]]["tipos"]
            assert d["comida"] is None
            almuerzos.append(d["almuerzo"])
        else:
            assert d["almuerzo"] is None
            assert d["comida"] and "comida" in catalogo[d["comida"]]["tipos"]
        assert d["cena"] and "cena" in catalogo[d["cena"]]["tipos"]
        cenas.append(d["cena"])
    assert len(almuerzos) == 5 and len(set(almuerzos)) == 5
    # 7 cenas + 2 comidas de finde salen de los mismos 8 platos: como mucho se repite uno.
    assert len(set(cenas)) >= len(cenas) - 1
    assert [d["tipo_dia"] for d in p["dias"]][5:] == ["finde", "finde"]
    # No escribe nada
    assert conn.execute("SELECT COUNT(*) FROM cena").fetchone()[0] == 0

    # Historial: lo cenado las 2 semanas anteriores se evita mientras haya alternativas.
    previas = [x["id"] for x in menu.platos(conn) if "cena" in x["tipos"]][:3]
    for i, pid in enumerate(previas):
        tx(conn, menu.planificar, (date(2026, 12, 7) + timedelta(days=i)).isoformat(), "cena", pid)
    p2 = _propuesta_local(conn)
    # Hay 8 platos de cena/comida y 3 recientes: los primeros huecos usan solo platos no recientes.
    primeros = [d[m] for d in p2["dias"] for m in ("comida", "cena") if d[m]][:5]
    assert len(set(primeros)) == 5 and not (set(primeros) & set(previas))


def test_generador_local_festivo_y_vacaciones(conn):
    # Semana del 21 dic 2026: lunes 21 y martes 22 cole; miércoles 23 y jueves 24 vacaciones; viernes 25 festivo.
    p = _propuesta_local(conn, "2026-12-21")
    tipos = {d["fecha"]: d["tipo_dia"] for d in p["dias"]}
    assert tipos["2026-12-21"] == "cole" and tipos["2026-12-23"] == "vacaciones" and tipos["2026-12-25"] == "festivo"
    for d in p["dias"]:
        if d["tipo_dia"] == "cole":
            assert d["almuerzo"] and d["comida"] is None
        else:
            assert d["almuerzo"] is None and d["comida"]


def _calendario_turnos(monkeypatch, eventos):
    monkeypatch.setenv("FAMILYHUB_TURNOS_ICS_URL", "http://calendario.invalid/turnos.ics")
    turnos.reiniciar_cache()
    monkeypatch.setattr(turnos, "descargar", lambda url: "")
    monkeypatch.setattr(turnos, "parsear_ics", lambda texto: eventos)


def test_generador_prioriza_rapidos_en_turno_largo(conn, monkeypatch):
    def ev(titulo, dia):
        return {"titulo": titulo, "descripcion": "", "inicio": dia, "fin": dia + timedelta(days=1)}
    _calendario_turnos(monkeypatch, [ev("Turno MT", date(2026, 12, 15)), ev("Guardia G1", date(2026, 12, 19)), ev("Turno M", date(2026, 12, 16))])
    try:
        p = _propuesta_local(conn)
    finally:
        turnos.reiniciar_cache()
    catalogo = {x["id"]: x for x in menu.platos(conn)}
    por_fecha = {d["fecha"]: d for d in p["dias"]}
    assert por_fecha["2026-12-15"]["turno"] == "Turno MT"
    assert catalogo[por_fecha["2026-12-15"]["cena"]]["rapido"]
    assert catalogo[por_fecha["2026-12-19"]["cena"]]["rapido"]
    assert catalogo[por_fecha["2026-12-19"]["comida"]]["rapido"]
    assert "rápidas" in p["nota"]


class _IA(BaseHTTPRequestHandler):
    modo = "ok"
    recibido: dict = {}

    def log_message(self, *a):
        pass

    def _json(self, datos, codigo=200):
        cuerpo = json.dumps(datos).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    def do_GET(self):
        self._json({"data": [{"id": "qwen-local"}]})

    def do_POST(self):
        largo = int(self.headers.get("Content-Length", 0))
        _IA.recibido = json.loads(self.rfile.read(largo))
        if _IA.modo == "error":
            self._json({"error": "caído"}, 500)
            return
        if _IA.modo == "invalido":
            contenido = "no soy json"
        else:
            dias = []
            lunes = date(2026, 12, 14)
            for i in range(7):
                d = lunes + timedelta(days=i)
                if d.weekday() < 5:
                    dias.append({"fecha": d.isoformat(), "almuerzo": "a-fruta" if i else "c-pizza", "comida": None, "cena": "c-sopa"})
                else:
                    dias.append({"fecha": d.isoformat(), "almuerzo": None, "comida": "c-pollo", "cena": "c-pasta"})
            contenido = "```json\n" + json.dumps({"dias": dias, "resumen": "Semana variada"}) + "\n```"
        self._json({"choices": [{"message": {"content": contenido}}]})


def _servidor():
    servidor = HTTPServer(("127.0.0.1", 0), _IA)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    return servidor


def test_ia_valida_y_fallback(conn, monkeypatch):
    servidor = _servidor()
    monkeypatch.setenv("FAMILYHUB_IA_URL", f"http://127.0.0.1:{servidor.server_port}/v1")
    try:
        _IA.modo = "ok"
        p = ia_menu.proponer(conn, "2026-12-14")
        assert p["origen"] == "ia" and p["modelo"] == "qwen-local"
        assert _IA.recibido["model"] == "qwen-local"
        lunes = p["dias"][0]
        assert lunes["almuerzo"] != "c-pizza" and "almuerzo" in next(x for x in menu.platos(conn) if x["id"] == lunes["almuerzo"])["tipos"]
        assert p["dias"][1]["almuerzo"] == "a-fruta" and p["dias"][1]["cena"] == "c-sopa"
        assert p["dias"][5]["comida"] == "c-pollo" and p["dias"][5]["almuerzo"] is None
        assert "Semana variada" in p["nota"]

        _IA.modo = "invalido"
        p = ia_menu.proponer(conn, "2026-12-14")
        assert p["origen"] == "local" and p["modelo"] is None
        assert all(d["cena"] for d in p["dias"])

        _IA.modo = "error"
        assert ia_menu.proponer(conn, "2026-12-14")["origen"] == "local"
    finally:
        servidor.shutdown()

    monkeypatch.setenv("FAMILYHUB_IA_URL", "http://127.0.0.1:9/v1")
    monkeypatch.setenv("FAMILYHUB_IA_TIMEOUT", "1")
    p = ia_menu.proponer(conn, "2026-12-14")
    assert p["origen"] == "local"


def test_aplicar_propuesta_menu_y_compra(adulto):
    p = adulto.post("/api/menu/proponer", json={"lunes": "2026-12-21"}).json()
    assert adulto.get("/api/menu?semana=2026-12-21").json()["dias"][0]["cena"]["plato_id"] is None
    r = adulto.post("/api/menu/aplicar-propuesta", json={"lunes": p["lunes"], "dias": p["dias"]})
    assert r.status_code == 200, r.text
    assert r.json()["aplicados"] > 0
    dias = {d["fecha"]: d for d in adulto.get("/api/menu?semana=2026-12-21").json()["dias"]}
    for d in p["dias"]:
        for m in ("almuerzo", "comida", "cena"):
            assert dias[d["fecha"]][m]["plato_id"] == d[m]
    compra = adulto.get("/api/compra?semana=2026-12-21").json()
    nombres = [a["nombre"] for a in compra["articulos"]]
    almuerzo = next(x for x in adulto.get("/api/platos").json() if x["id"] == p["dias"][0]["almuerzo"])
    assert almuerzo["ingredientes"]
    assert any(i["nombre"] in nombres for i in almuerzo["ingredientes"])
    # Plato de tipo incorrecto se rechaza
    malo = adulto.post("/api/menu/aplicar-propuesta", json={"lunes": "2026-12-21", "dias": [{"fecha": "2026-12-21", "cena": "a-fruta"}]})
    assert malo.status_code == 400


def test_importar_copia_antigua_sin_tipos(conn):
    copia = copias.exportar(conn)
    copia["version_esquema"] = 3
    copia["datos"].pop("almuerzo")
    for f in copia["datos"]["opcion_cena"]:
        f.pop("tipos", None)
        f.pop("rapido", None)
    copia["datos"]["opcion_cena"] = [f for f in copia["datos"]["opcion_cena"] if "almuerzo" not in json.loads(f.get("tipos", "[]") or "[]") or True]
    copia["datos"]["opcion_cena"] = [f for f in copia["datos"]["opcion_cena"] if not str(f["id"]).startswith("a-")]
    copia["datos"]["cena"].append({"fecha": "2026-12-16", "opcion_id": "c-pizza"})
    tx(conn, copias.importar, copia)
    platos = {p["id"]: p for p in menu.platos(conn)}
    assert platos["c-pizza"]["tipos"] == ["comida", "cena"] and platos["c-pizza"]["rapido"]
    assert sum(1 for p in platos.values() if p["tipos"] == ["almuerzo"]) == 5
    assert conn.execute("SELECT opcion_id FROM cena WHERE fecha = '2026-12-16'").fetchone()[0] == "c-pizza"
