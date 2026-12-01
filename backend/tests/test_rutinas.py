"""Reinicio diario en hora de Madrid (en el servidor)."""
from app import reglas, reloj
from app.db import transaccion
from app.estado import estado
from conftest import momento


def hecha(conn, tarea_id):
    return next(t for t in estado(conn)["tareas"] if t["id"] == tarea_id)["hecha"]


def test_recurrente_se_reinicia_a_medianoche_de_madrid(conn):
    reloj.fijar(momento("2026-12-01 23:30"))
    with transaccion(conn):
        reglas.marcar_tarea(conn, "t-alvaro-mochila", True)
    assert hecha(conn, "t-alvaro-mochila")
    # 23:59 en Madrid sigue siendo el mismo día aunque en UTC sea 22:59
    reloj.fijar(momento("2026-12-01 23:59"))
    assert hecha(conn, "t-alvaro-mochila")
    # 00:01 en Madrid (23:01 UTC del día anterior): ya es otro día en casa
    reloj.fijar(momento("2026-12-02 00:01"))
    assert estado(conn)["hoy"] == "2026-12-02"
    assert not hecha(conn, "t-alvaro-mochila")
    # los puntos se conservan
    assert reglas.saldo(conn, "alvaro") == 10


def test_no_recurrente_sigue_hecha(conn):
    with transaccion(conn):
        reglas.editar_tarea(conn, "t-laura-recoger", {"recurrente": False})
        reglas.marcar_tarea(conn, "t-laura-recoger", True)
    reloj.fijar(momento("2026-12-05 09:00"))
    assert hecha(conn, "t-laura-recoger")


def test_reinicio_manual_conserva_puntos(conn):
    with transaccion(conn):
        reglas.marcar_tarea(conn, "t-laura-cama", True)
        reglas.marcar_tarea(conn, "t-laura-dientes-m", True)
    with transaccion(conn):
        assert reglas.reiniciar_rutinas_hoy(conn) == 2
    assert not hecha(conn, "t-laura-cama")
    assert reglas.saldo(conn, "laura") == 15


def test_horario_de_verano(conn):
    # Último domingo de marzo: el día sigue siendo el mismo aunque cambie el desfase UTC.
    reloj.fijar(momento("2027-03-28 01:30"))
    assert reloj.hoy().isoformat() == "2027-03-28"
    reloj.fijar(momento("2027-03-28 23:30"))
    assert reloj.hoy().isoformat() == "2027-03-28"
