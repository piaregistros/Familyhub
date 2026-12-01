"""Libro de puntos: el saldo es la suma de movimientos y los movimientos no se tocan."""
import sqlite3

import pytest

from app import reglas, reloj
from app.db import transaccion
from conftest import momento


def tx(conn, fn, *args):
    with transaccion(conn):
        return fn(conn, *args)


def test_semilla_real_sin_puntos(conn):
    assert reglas.saldos(conn) == {}
    nombres = [f["nombre"] for f in conn.execute("SELECT nombre FROM miembro ORDER BY orden")]
    assert nombres == ["Pablo", "Laura", "Álvaro"]


def test_completar_y_deshacer_anota_movimientos(conn):
    t = "t-laura-cama"
    assert tx(conn, reglas.marcar_tarea, t, True) == {"cambio": True, "puntos": 10}
    assert reglas.saldo(conn, "laura") == 10
    # repetir no suma dos veces
    assert tx(conn, reglas.marcar_tarea, t, True)["cambio"] is False
    assert reglas.saldo(conn, "laura") == 10
    tx(conn, reglas.marcar_tarea, t, False)
    assert reglas.saldo(conn, "laura") == 0
    tipos = [f["tipo"] for f in conn.execute("SELECT tipo FROM movimiento ORDER BY id")]
    assert tipos == ["tarea", "deshacer"]


def test_deshacer_devuelve_lo_ganado_aunque_cambie_el_valor(conn):
    t = "t-laura-cama"
    tx(conn, reglas.marcar_tarea, t, True)
    tx(conn, reglas.editar_tarea, t, {"puntos": 50})
    tx(conn, reglas.marcar_tarea, t, False)
    assert reglas.saldo(conn, "laura") == 0


def test_movimientos_no_se_modifican_ni_borran(conn):
    tx(conn, reglas.marcar_tarea, "t-laura-cama", True)
    with pytest.raises(sqlite3.DatabaseError):
        conn.execute("UPDATE movimiento SET puntos = 999")
    with pytest.raises(sqlite3.DatabaseError):
        conn.execute("DELETE FROM movimiento")


def test_ajuste_manual_requiere_motivo(conn):
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.ajustar_puntos, "laura", 5, "  ")
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.ajustar_puntos, "laura", 0, "nada")
    tx(conn, reglas.ajustar_puntos, "laura", -3, "Corrección")
    assert reglas.saldo(conn, "laura") == -3


def test_desmarcar_otro_dia_no_permitido(conn):
    tx(conn, reglas.editar_tarea, "t-laura-deberes", {"recurrente": False})
    tx(conn, reglas.marcar_tarea, "t-laura-deberes", True)
    reloj.fijar(momento("2026-12-02 10:00"))
    with pytest.raises(reglas.ErrorRegla) as e:
        tx(conn, reglas.marcar_tarea, "t-laura-deberes", False)
    assert e.value.estado == 409
    assert reglas.saldo(conn, "laura") == 20


def test_revision_sube_con_cada_escritura(conn):
    from app.db import revision

    antes = revision(conn)
    tx(conn, reglas.marcar_tarea, "t-laura-cama", True)
    assert revision(conn) == antes + 1
