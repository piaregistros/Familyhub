"""Planificador de comidas: migración desde las cenas, menú semanal, copiar semana, compra y vista de pantalla."""
import json

from fastapi.testclient import TestClient

from app import copias, db, menu, reglas
from app.db import conectar, migrar, transaccion
from app.estado import estado


def tx(conn, fn, *args, **kwargs):
    with transaccion(conn):
        return fn(conn, *args, **kwargs)


def test_migracion_2_conserva_las_cenas(tmp_path, monkeypatch):
    ruta = str(tmp_path / "v1.db")
    conn = conectar(ruta)
    with transaccion(conn):
        db._m1_inicial(conn)
        conn.execute("PRAGMA user_version = 1")
        conn.execute("INSERT INTO opcion_cena (id, etiqueta, icono, orden) VALUES ('c-pizza', 'Pizza', '🍕', 0)")
        conn.execute("INSERT INTO cena (fecha, opcion_id) VALUES ('2026-12-18', 'c-pizza')")
    monkeypatch.undo()
    assert migrar(conn) == db.version_esquema() >= 2
    assert conn.execute("SELECT opcion_id FROM cena WHERE fecha = '2026-12-18'").fetchone()[0] == "c-pizza"
    plato = conn.execute("SELECT ingredientes, categoria FROM opcion_cena WHERE id = 'c-pizza'").fetchone()
    assert plato["ingredientes"] == "[]" and plato["categoria"] == "otros"
    tablas = {f[0] for f in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    assert {"comida", "comida_persona", "presencia", "compra_manual", "compra_estado"} <= tablas
    assert migrar(conn) == db.version_esquema()
    conn.close()


def test_platos_con_ingredientes(conn):
    id_ = tx(conn, menu.guardar_plato, None, {
        "etiqueta": "Lentejas", "icono": "🍲", "categoria": "despensa",
        "ingredientes": "Lentejas, Zanahoria\nChorizo; lentejas",
    })
    plato = next(p for p in menu.platos(conn) if p["id"] == id_)
    assert [i["nombre"] for i in plato["ingredientes"]] == ["Lentejas", "Zanahoria", "Chorizo"]
    tx(conn, menu.guardar_plato, id_, {"etiqueta": "Lentejas con chorizo", "ingredientes": [{"nombre": "Lentejas", "cantidad": "500 g", "categoria": "despensa"}]})
    plato = next(p for p in menu.platos(conn) if p["id"] == id_)
    assert plato["etiqueta"] == "Lentejas con chorizo" and plato["ingredientes"][0]["cantidad"] == "500 g"


def test_menu_comida_y_cena_reutiliza_cenas(conn):
    tx(conn, reglas.planificar_cena, "2026-12-15", "c-pizza")  # la API antigua de cenas
    assert menu.semana_menu(conn, "2026-12-17")["dias"][1]["cena"]["plato_id"] == "c-pizza"
    tx(conn, menu.planificar, "2026-12-15", "comida", "c-pasta")
    semana = menu.semana_menu(conn, "2026-12-14")
    assert semana["semana"] == {"desde": "2026-12-14", "hasta": "2026-12-20"}
    assert semana["dias"][1]["comida"]["plato_id"] == "c-pasta"
    assert estado(conn, None) is not None
    tx(conn, menu.planificar, "2026-12-15", "comida", None)
    assert menu.semana_menu(conn, "2026-12-15")["dias"][1]["comida"]["plato_id"] is None


def test_platos_por_persona_y_presencia(conn):
    tx(conn, menu.planificar, "2026-12-16", "cena", "c-pollo", {"laura": "c-tortilla"})
    tx(conn, menu.marcar_presencia, "2026-12-16", "pablo", "cena", False)
    dia = menu.semana_menu(conn, "2026-12-16")["dias"][2]["cena"]
    assert dia["plato_id"] == "c-pollo" and dia["por_persona"] == {"laura": "c-tortilla"}
    assert dia["fuera"] == ["pablo"] and dia["comen"] == len(menu.semana_menu(conn)["personas"]) - 1
    tx(conn, menu.marcar_presencia, "2026-12-16", "pablo", "cena", True)
    assert menu.semana_menu(conn, "2026-12-16")["dias"][2]["cena"]["fuera"] == []
    tx(conn, menu.planificar, "2026-12-16", "cena", None)
    assert menu.semana_menu(conn, "2026-12-16")["dias"][2]["cena"]["por_persona"] == {}


def test_copiar_semana_anterior(conn):
    tx(conn, menu.planificar, "2026-12-07", "comida", "c-pasta")
    tx(conn, menu.planificar, "2026-12-08", "cena", "c-pollo", {"alvaro": "c-sopa"})
    tx(conn, menu.marcar_presencia, "2026-12-08", "pablo", "cena", False)
    tx(conn, menu.planificar, "2026-12-14", "comida", "c-pizza")
    r = tx(conn, menu.copiar_semana, "2026-12-16", False)
    assert r["copiados"] == 1  # la comida del lunes ya estaba planificada y se conserva
    semana = menu.semana_menu(conn, "2026-12-14")
    assert semana["dias"][0]["comida"]["plato_id"] == "c-pizza"
    assert semana["dias"][1]["cena"]["plato_id"] == "c-pollo"
    assert semana["dias"][1]["cena"]["por_persona"] == {"alvaro": "c-sopa"}
    assert semana["dias"][1]["cena"]["fuera"] == ["pablo"]
    r = tx(conn, menu.copiar_semana, "2026-12-14", True)
    assert r["copiados"] == 2
    assert menu.semana_menu(conn, "2026-12-14")["dias"][0]["comida"]["plato_id"] == "c-pasta"


def _con_ingredientes(conn):
    tx(conn, menu.guardar_plato, "c-pasta", {"etiqueta": "Pasta", "ingredientes": [
        {"nombre": "Pasta", "cantidad": "500 g", "categoria": "despensa"}, {"nombre": "Tomate", "categoria": "frutas_verduras"}]})
    tx(conn, menu.guardar_plato, "c-pizza", {"etiqueta": "Pizza", "ingredientes": [
        {"nombre": "tomate", "cantidad": "2", "categoria": "frutas_verduras"}, {"nombre": "Queso", "categoria": "lacteos_huevos"}]})


def test_lista_compra_desde_menu_y_manuales(conn):
    _con_ingredientes(conn)
    tx(conn, menu.planificar, "2026-12-15", "comida", "c-pasta")
    tx(conn, menu.planificar, "2026-12-16", "cena", "c-pizza")
    lista = menu.lista_compra(conn, "2026-12-14")
    por_clave = {a["clave"]: a for a in lista["articulos"]}
    assert set(por_clave) == {"pasta", "tomate", "queso"}
    assert por_clave["tomate"]["platos"] == ["Pasta", "Pizza"] and por_clave["tomate"]["cantidades"] == ["2"]
    assert [a["categoria"] for a in lista["articulos"]] == ["frutas_verduras", "lacteos_huevos", "despensa"]

    id_ = tx(conn, menu.anadir_manual, {"nombre": "Papel higiénico", "categoria": "limpieza_hogar"})
    tx(conn, menu.marcar_compra, "2026-12-14", "tomate", True)
    tx(conn, menu.marcar_compra, None, f"manual:{id_}", True)
    lista = menu.lista_compra(conn, "2026-12-14")
    marcados = {a["clave"]: a["comprado"] for a in lista["articulos"]}
    assert marcados["tomate"] and marcados[f"manual:{id_}"] and not marcados["pasta"]
    assert lista["pendientes"] == 2
    # Lo marcado es de esa semana: la siguiente empieza sin marcar
    assert not any(a["comprado"] for a in menu.lista_compra(conn, "2026-12-21")["articulos"] if a["origen"] == "menu")

    assert tx(conn, menu.limpiar_comprados, "2026-12-14") == 2
    claves = {a["clave"] for a in menu.lista_compra(conn, "2026-12-14")["articulos"]}
    assert claves == {"pasta", "queso"}


def test_compra_escala_con_quien_come_en_casa(conn):
    _con_ingredientes(conn)
    tx(conn, menu.planificar, "2026-12-15", "comida", "c-pasta")
    personas = len(menu.semana_menu(conn)["personas"])
    assert next(a for a in menu.lista_compra(conn, "2026-12-15")["articulos"] if a["clave"] == "pasta")["personas"] == personas
    tx(conn, menu.marcar_presencia, "2026-12-15", "pablo", "comida", False)
    assert next(a for a in menu.lista_compra(conn, "2026-12-15")["articulos"] if a["clave"] == "pasta")["personas"] == personas - 1


def test_exportar_importar_incluye_menu_y_compra(conn):
    _con_ingredientes(conn)
    tx(conn, menu.planificar, "2026-12-15", "comida", "c-pasta")
    tx(conn, menu.anadir_manual, {"nombre": "Leche"})
    copia = json.loads(json.dumps(copias.exportar(conn)))
    assert copia["datos"]["comida"] == [{"fecha": "2026-12-15", "opcion_id": "c-pasta"}]
    tx(conn, menu.planificar, "2026-12-15", "comida", None)
    tx(conn, copias.importar, copia)
    assert menu.semana_menu(conn, "2026-12-15")["dias"][1]["comida"]["plato_id"] == "c-pasta"
    assert any(a["nombre"] == "Leche" for a in menu.lista_compra(conn)["articulos"])
    # Una copia antigua (sin las tablas nuevas) se sigue pudiendo importar
    antigua = json.loads(json.dumps(copia))
    for t in ("comida", "comida_persona", "presencia", "compra_manual", "compra_estado"):
        antigua["datos"].pop(t)
    tx(conn, copias.importar, antigua)


def _cliente():
    from app.main import app

    return TestClient(app, headers={"x-familyhub": "1"})


def test_api_permisos_menu_y_compra(cliente):
    assert cliente.get("/api/menu").status_code == 200
    assert cliente.put("/api/menu", json={"fecha": "2026-12-15", "momento": "comida", "plato_id": "c-pasta"}).status_code == 401
    assert cliente.post("/api/menu/copiar-semana-anterior", json={}).status_code == 401
    assert cliente.post("/api/platos", json={"etiqueta": "X"}).status_code == 401
    # La lista de la compra se usa en el súper desde el móvil: no pide PIN
    assert cliente.post("/api/compra", json={"nombre": "Pan"}).status_code == 200
    assert cliente.get("/api/compra").status_code == 200
    assert cliente.get("/api/menu?semana=ayer").status_code == 400


def test_api_flujo_con_pin(adulto):
    r = adulto.post("/api/platos", json={"etiqueta": "Arroz con pollo", "ingredientes": [{"nombre": "Arroz", "cantidad": "400 g"}]})
    assert r.status_code == 200
    plato = r.json()["id"]
    assert adulto.put("/api/menu", json={"fecha": "2026-12-15", "momento": "comida", "plato_id": plato}).status_code == 200
    assert adulto.put("/api/menu", json={"fecha": "2026-12-15", "momento": "merienda", "plato_id": plato}).status_code == 400
    semana = adulto.get("/api/menu?semana=2026-12-15").json()
    assert semana["dias"][1]["comida"]["plato_id"] == plato
    compra = adulto.get("/api/compra?semana=2026-12-15").json()
    assert [a["nombre"] for a in compra["articulos"]] == ["Arroz"]
    assert adulto.put("/api/compra/marcar", json={"semana": "2026-12-15", "clave": "arroz", "comprado": True}).status_code == 200
    assert adulto.get("/api/compra?semana=2026-12-15").json()["pendientes"] == 0
    pantalla = adulto.get("/api/pantalla").json()
    assert {"hoy", "manana", "dia_hoy", "dia_manana", "semana", "compra", "platos"} <= set(pantalla)
    assert "miembros" not in pantalla and "pin_inicial" not in pantalla
    assert adulto.delete(f"/api/platos/{plato}").status_code == 200
    assert adulto.get("/api/menu?semana=2026-12-15").json()["dias"][1]["comida"]["plato_id"] is None
