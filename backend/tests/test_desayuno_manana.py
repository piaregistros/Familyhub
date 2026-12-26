"""Desayuno elegido la tarde-noche anterior para el día siguiente."""
from datetime import timedelta

from app import reloj
from app.estado import estado


def test_desayuno_de_manana_se_guarda_y_no_pisa_el_de_hoy(cliente):
    hoy = reloj.hoy()
    manana = (hoy + timedelta(days=1)).isoformat()

    assert cliente.put("/api/desayunos", json={"miembro_id": "laura", "opcion_id": "d-batido"}).status_code == 200
    r = cliente.put("/api/desayunos", json={"miembro_id": "laura", "opcion_id": "d-cereales", "fecha": manana})
    assert r.status_code == 200, r.text
    r = cliente.put("/api/desayunos", json={"miembro_id": "alvaro", "opcion_id": "d-batido", "fecha": manana})
    assert r.status_code == 200, r.text

    datos = cliente.get("/api/estado").json()
    assert datos["hoy"] == hoy.isoformat()
    assert datos["manana"] == manana
    assert datos["desayunos"] == {"laura": "d-batido"}
    assert datos["desayunos_manana"] == {"laura": "d-cereales", "alvaro": "d-batido"}


def test_el_desayuno_elegido_por_la_tarde_aparece_a_la_manana_siguiente(cliente):
    from conftest import momento

    reloj.fijar(momento("2026-12-01 18:30"))
    manana = (reloj.hoy() + timedelta(days=1)).isoformat()
    r = cliente.put("/api/desayunos", json={"miembro_id": "alvaro", "opcion_id": "d-cereales", "fecha": manana})
    assert r.status_code == 200, r.text
    assert cliente.get("/api/estado").json()["desayunos_manana"] == {"alvaro": "d-cereales"}

    reloj.fijar(momento("2026-12-02 08:00"))
    datos = cliente.get("/api/estado").json()
    assert datos["hoy"] == manana
    assert datos["desayunos"] == {"alvaro": "d-cereales"}
    assert datos["desayunos_manana"] == {}


def test_no_se_puede_elegir_desayuno_para_ayer(cliente):
    ayer = (reloj.hoy() - timedelta(days=1)).isoformat()
    r = cliente.put("/api/desayunos", json={"miembro_id": "laura", "opcion_id": "d-batido", "fecha": ayer})
    assert r.status_code == 400
