import pytest

from app import reglas
from app.db import transaccion
from app.estado import estado


def tx(conn, fn, *args):
    with transaccion(conn):
        return fn(conn, *args)


def test_alta_de_miembro_con_rol(conn):
    mid = tx(conn, reglas.crear_miembro, {"nombre": "Estefi", "avatar": "👩🏻", "rol": "adulto"})
    m = next(m for m in estado(conn)["miembros"] if m["id"] == mid)
    assert m["rol"] == "adulto" and m["rutinas"] is False and m["desayuno"] is False


def test_eliminar_miembro_reasigna_tareas_y_conserva_historial(conn):
    tx(conn, reglas.marcar_tarea, "t-alvaro-cama", True)
    eid = tx(conn, reglas.crear_evento, {"titulo": "Fútbol", "miembro_id": "alvaro", "fecha": "2026-12-03"})
    tx(conn, reglas.elegir_desayuno, "alvaro", "d-cereales")
    resultado = tx(conn, reglas.eliminar_miembro, "alvaro", "laura")
    assert resultado["tareas"] == 7 and resultado["eventos"] == 1
    e = estado(conn)
    assert "alvaro" not in {m["id"] for m in e["miembros"]}
    assert all(t["miembro_id"] != "alvaro" for t in e["tareas"])
    assert conn.execute("SELECT miembro_id FROM evento WHERE id = ?", (eid,)).fetchone()[0] == "laura"
    assert conn.execute("SELECT COUNT(*) FROM desayuno WHERE miembro_id = 'alvaro'").fetchone()[0] == 0
    # el historial de puntos sigue ahí
    assert reglas.saldo(conn, "alvaro") == 10


def test_eliminar_miembro_sin_destino_desactiva_tareas(conn):
    eid = tx(conn, reglas.crear_evento, {"titulo": "Médico", "miembro_id": "alvaro", "fecha": "2026-12-03"})
    tx(conn, reglas.eliminar_miembro, "alvaro", None)
    assert conn.execute("SELECT COUNT(*) FROM tarea WHERE miembro_id = 'alvaro' AND activa = 1").fetchone()[0] == 0
    assert conn.execute("SELECT miembro_id FROM evento WHERE id = ?", (eid,)).fetchone()[0] is None


def test_no_se_elimina_el_ultimo_miembro(conn):
    tx(conn, reglas.eliminar_miembro, "alvaro", None)
    tx(conn, reglas.eliminar_miembro, "laura", None)
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.eliminar_miembro, "pablo", None)


def test_desayuno_por_miembro(conn):
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.elegir_desayuno, "pablo", "d-cereales")  # Pablo no lo tiene activado
    tx(conn, reglas.elegir_desayuno, "laura", "d-batido")
    assert estado(conn)["desayunos"] == {"laura": "d-batido"}
    nombres = [o["etiqueta"] for o in estado(conn)["opciones_desayuno"]]
    assert "Batido" in nombres and nombres[0] == "Tostada de pavo y queso"


def test_borrar_opcion_limpia_elecciones(conn):
    tx(conn, reglas.elegir_desayuno, "laura", "d-batido")
    opciones = [dict(o) for o in estado(conn)["opciones_desayuno"] if o["id"] != "d-batido"]
    tx(conn, reglas.guardar_opciones, "opcion_desayuno", opciones)
    assert estado(conn)["desayunos"] == {}


def test_agenda_con_fechas_reales_y_semana(conn):
    tx(conn, reglas.crear_evento, {"titulo": "Natación", "miembro_id": "laura", "fecha": "2026-12-02", "hora_inicio": "17:30", "hora_fin": "18:30"})
    tx(conn, reglas.crear_evento, {"titulo": "Cumple", "fecha": "2026-12-08"})
    e = estado(conn)
    assert e["semana"] == {"desde": "2026-11-30", "hasta": "2026-12-06"}
    assert [x["titulo"] for x in e["eventos"]] == ["Natación"]
    from datetime import date

    siguiente = estado(conn, date(2026, 12, 8))
    assert [x["titulo"] for x in siguiente["eventos"]] == ["Cumple"]
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.crear_evento, {"titulo": "Mal", "fecha": "Hoy"})
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.crear_evento, {"titulo": "Mal", "fecha": "2026-12-02", "hora_inicio": "18:00", "hora_fin": "17:00"})


def test_cenas_por_fecha(conn):
    tx(conn, reglas.planificar_cena, "2026-12-04", "c-pizza")
    assert estado(conn)["cenas"] == {"2026-12-04": "c-pizza"}
    tx(conn, reglas.planificar_cena, "2026-12-04", None)
    assert estado(conn)["cenas"] == {}


def test_disposicion_se_normaliza(conn):
    limpio = tx(conn, reglas.guardar_disposicion, {"columnas": 5, "orden": ["cena", "inventada"], "visibles": {"cena": False}})
    assert limpio["columnas"] == 2
    assert limpio["orden"][0] == "cena" and "inventada" not in limpio["orden"] and len(limpio["orden"]) == 5
    assert limpio["visibles"]["cena"] is False and limpio["visibles"]["tareas"] is True
