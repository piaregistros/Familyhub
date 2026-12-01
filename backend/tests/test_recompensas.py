import pytest

from app import reglas, reloj
from app.db import transaccion
from conftest import momento


def tx(conn, fn, *args):
    with transaccion(conn):
        return fn(conn, *args)


def test_sin_puntos_no_se_canjea(conn):
    with pytest.raises(reglas.ErrorRegla) as e:
        tx(conn, reglas.canjear, "r-helado", "laura")
    assert "faltan 60" in e.value.mensaje


def test_canje_repetible_sin_limite(conn):
    tx(conn, reglas.ajustar_puntos, "laura", 200, "Regalo")
    tx(conn, reglas.canjear, "r-helado", "laura")
    tx(conn, reglas.canjear, "r-helado", "laura")
    assert reglas.saldo(conn, "laura") == 80
    assert conn.execute("SELECT COUNT(*) FROM canje").fetchone()[0] == 2


def test_limite_por_semana_y_miembro(conn):
    tx(conn, reglas.ajustar_puntos, "laura", 500, "x")
    tx(conn, reglas.ajustar_puntos, "alvaro", 500, "x")
    tx(conn, reglas.canjear, "r-peli", "laura")  # martes 1/12
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.canjear, "r-peli", "laura")
    tx(conn, reglas.canjear, "r-peli", "alvaro")  # el límite es por miembro
    reloj.fijar(momento("2026-12-06 20:00"))  # domingo, misma semana
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.canjear, "r-peli", "laura")
    reloj.fijar(momento("2026-12-07 08:00"))  # lunes: semana nueva
    tx(conn, reglas.canjear, "r-peli", "laura")


def test_limite_diario_y_mensual(conn):
    tx(conn, reglas.ajustar_puntos, "laura", 1000, "x")
    tx(conn, reglas.canjear, "r-pantalla", "laura")
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.canjear, "r-pantalla", "laura")
    reloj.fijar(momento("2026-12-02 08:00"))
    tx(conn, reglas.canjear, "r-pantalla", "laura")
    rid = tx(conn, reglas.crear_recompensa, {"titulo": "Excursión", "icono": "🏞️", "coste": 10, "limite": 2, "periodo": "mes"})
    tx(conn, reglas.canjear, rid, "laura")
    reloj.fijar(momento("2026-12-31 22:00"))
    tx(conn, reglas.canjear, rid, "laura")
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.canjear, rid, "laura")
    reloj.fijar(momento("2027-01-01 00:30"))
    tx(conn, reglas.canjear, rid, "laura")


def test_anular_canje_devuelve_puntos_y_libera_limite(conn):
    tx(conn, reglas.ajustar_puntos, "laura", 100, "x")
    canje = tx(conn, reglas.canjear, "r-peli", "laura")
    assert reglas.saldo(conn, "laura") == 0
    tx(conn, reglas.anular_canje, canje["canje_id"])
    assert reglas.saldo(conn, "laura") == 100
    tx(conn, reglas.canjear, "r-peli", "laura")
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.anular_canje, canje["canje_id"])


def test_limite_y_periodo_van_juntos(conn):
    rid = tx(conn, reglas.crear_recompensa, {"titulo": "A", "coste": 5, "limite": 3, "periodo": None})
    fila = conn.execute("SELECT limite, periodo FROM recompensa WHERE id = ?", (rid,)).fetchone()
    assert (fila[0], fila[1]) == (None, None)
    with pytest.raises(reglas.ErrorRegla):
        tx(conn, reglas.crear_recompensa, {"titulo": "B", "coste": 5, "limite": 3, "periodo": "año"})


def test_recompensa_borrada_conserva_historial(conn):
    tx(conn, reglas.ajustar_puntos, "laura", 100, "x")
    tx(conn, reglas.canjear, "r-helado", "laura")
    tx(conn, reglas.eliminar_recompensa, "r-helado")
    fila = conn.execute("SELECT titulo FROM canje").fetchone()
    assert fila[0] == "Helado especial el finde"
