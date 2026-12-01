"""API y PIN de adulto."""
from app import auth
from conftest import PIN


def test_salud_y_estado_abiertos(cliente):
    assert cliente.get("/api/salud").json()["ok"] is True
    e = cliente.get("/api/estado").json()
    assert e["hoy"] == "2026-12-01" and e["zona"] == "Europe/Madrid"
    assert e["adulto"] is False and e["pin_configurado"] is True and e["pin_inicial"] is True


def test_el_pin_se_guarda_como_hash(conn, cliente):
    guardado = conn.execute("SELECT valor FROM meta WHERE clave = 'pin_hash'").fetchone()[0]
    assert PIN not in guardado and guardado.startswith("pbkdf2_sha256$")


def test_ninos_pueden_marcar_y_elegir_desayuno(cliente):
    assert cliente.post("/api/tareas/t-laura-cama/marcar", json={"hecha": True}).status_code == 200
    assert cliente.put("/api/desayunos", json={"miembro_id": "laura", "opcion_id": "d-cereales"}).status_code == 200
    e = cliente.get("/api/estado").json()
    assert next(m for m in e["miembros"] if m["id"] == "laura")["puntos"] == 10


def test_config_canjes_y_ajustes_piden_pin(cliente):
    protegidas = [
        ("post", "/api/tareas", {"titulo": "x", "miembro_id": "laura", "franja": "manana", "puntos": 1}),
        ("post", "/api/canjes", {"recompensa_id": "r-helado", "miembro_id": "laura"}),
        ("post", "/api/movimientos", {"miembro_id": "laura", "puntos": 100, "nota": "trampa"}),
        ("post", "/api/rutinas/reiniciar", None),
        ("put", "/api/cenas", {"fecha": "2026-12-01", "opcion_id": "c-pizza"}),
        ("delete", "/api/miembros/laura", None),
        ("get", "/api/exportar", None),
        ("put", "/api/disposicion", {"columnas": 1}),
    ]
    for metodo, url, cuerpo in protegidas:
        kwargs = {"json": cuerpo} if cuerpo is not None else {}
        r = getattr(cliente, metodo)(url, **kwargs)
        assert r.status_code == 401, (url, r.status_code)


def test_pin_correcto_abre_sesion(adulto):
    assert adulto.get("/api/adulto").json()["activo"] is True
    r = adulto.post("/api/movimientos", json={"miembro_id": "laura", "puntos": 100, "nota": "Buen trimestre"})
    assert r.status_code == 200
    r = adulto.post("/api/canjes", json={"recompensa_id": "r-helado", "miembro_id": "laura"})
    assert r.status_code == 200 and r.json()["saldo"] == 40
    historial = adulto.get("/api/movimientos?miembro_id=laura").json()
    assert [h["tipo"] for h in historial] == ["canje", "ajuste"]
    assert adulto.get("/api/canjes").json()[0]["titulo"] == "Helado especial el finde"
    adulto.delete("/api/adulto")
    assert adulto.get("/api/adulto").json()["activo"] is False


def test_pin_incorrecto_y_bloqueo(cliente):
    for _ in range(auth.FALLOS_POR_IP):
        assert cliente.post("/api/adulto", json={"pin": "0000"}).status_code == 401
    # bloqueado aunque ahora acierte
    assert cliente.post("/api/adulto", json={"pin": PIN}).status_code == 429
    # otra IP (detrás de Cloudflare) no está bloqueada
    r = cliente.post("/api/adulto", json={"pin": PIN}, headers={"cf-connecting-ip": "10.0.0.9"})
    assert r.status_code == 200


def test_bloqueo_global(cliente):
    for i in range(auth.FALLOS_GLOBALES):
        cliente.post("/api/adulto", json={"pin": "0000"}, headers={"cf-connecting-ip": f"10.1.0.{i}"})
    r = cliente.post("/api/adulto", json={"pin": PIN}, headers={"cf-connecting-ip": "10.2.0.1"})
    assert r.status_code == 429


def test_cambiar_pin_cierra_otras_sesiones(adulto):
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app, headers={"x-familyhub": "1"}) as otro:
        assert otro.post("/api/adulto", json={"pin": PIN}).status_code == 200
        assert adulto.put("/api/adulto/pin", json={"actual": PIN, "nuevo": "13579"}).status_code == 200
        assert otro.get("/api/adulto").json()["activo"] is False
    assert adulto.get("/api/adulto").json()["activo"] is True
    assert adulto.get("/api/estado").json()["pin_inicial"] is False
    assert adulto.put("/api/adulto/pin", json={"actual": "13579", "nuevo": "12"}).status_code == 400


def test_sesion_caduca(cliente, monkeypatch):
    import time

    assert cliente.post("/api/adulto", json={"pin": PIN}).status_code == 200
    real = time.time
    monkeypatch.setattr(time, "time", lambda: real() + 16 * 60)
    assert cliente.get("/api/adulto").json()["activo"] is False


def test_escrituras_sin_cabecera_rechazadas(cliente):
    r = cliente.post("/api/tareas/t-laura-cama/marcar", json={"hecha": True}, headers={"x-familyhub": ""})
    assert r.status_code == 403


def test_sin_pin_configurado(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient

    from app.main import app

    monkeypatch.delenv("FAMILYHUB_PIN_INICIAL")
    with TestClient(app, headers={"x-familyhub": "1"}) as c:
        assert c.get("/api/estado").json()["pin_configurado"] is False
        r = c.post("/api/adulto", json={"pin": "1234"})
        assert r.status_code == 409 and "familyhub-pin" in r.json()["detail"]


def test_errores_en_espanol(adulto):
    r = adulto.post("/api/canjes", json={"recompensa_id": "r-helado", "miembro_id": "alvaro"})
    assert r.status_code == 409 and "faltan" in r.json()["detail"]
    assert adulto.get("/api/no-existe").status_code == 404


def test_interfaz_spa(cliente, tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>hub</html>")
    (dist / "assets" / "a.js").write_text("x")
    assert "hub" in cliente.get("/").text
    assert "hub" in cliente.get("/config").text
    assert "immutable" in cliente.get("/assets/a.js").headers["cache-control"]
    assert "hub" in cliente.get("/../../etc/passwd").text
