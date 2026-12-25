"""Modo auto con festivos de España y Murcia y vacaciones escolares."""
from datetime import date

import pytest

from app import calendario_escolar, reloj, reglas

from conftest import momento


@pytest.mark.parametrize(
    "dia, esperado",
    [
        ("2026-12-25", "festivo"),     # Navidad, viernes
        ("2026-12-28", "vacaciones"),  # lunes de vacaciones de Navidad
        ("2026-06-09", "festivo"),     # Día de la Región de Murcia
        ("2026-11-07", "finde"),       # sábado
        ("2026-11-03", "cole"),        # martes escolar
        ("2026-01-01", "festivo"),
        ("2026-01-06", "festivo"),
        ("2026-01-07", "vacaciones"),
        ("2026-01-08", "cole"),
        ("2026-03-19", "festivo"),     # San José
        ("2026-04-02", "festivo"),     # Jueves Santo 2026
        ("2026-04-03", "festivo"),     # Viernes Santo 2026
        ("2026-03-28", "vacaciones"),  # Sábado de Pasión 2026... sábado: finde
        ("2026-04-06", "vacaciones"),  # Lunes de Pascua
        ("2026-04-07", "cole"),
        ("2026-06-24", "vacaciones"),
        ("2026-09-07", "vacaciones"),
        ("2026-09-08", "cole"),
        ("2026-12-06", "festivo"),     # domingo festivo: festivo antes que finde
        ("2027-03-25", "festivo"),     # Jueves Santo 2027
        ("2027-03-29", "vacaciones"),  # Lunes de Pascua 2027
    ],
)
def test_tipo_dia_auto(dia, esperado):
    d = date.fromisoformat(dia)
    if dia == "2026-03-28":
        esperado = "finde"
    assert calendario_escolar.tipo_dia_auto(d) == esperado


def test_pascua():
    assert calendario_escolar.domingo_pascua(2025) == date(2025, 4, 20)
    assert calendario_escolar.domingo_pascua(2026) == date(2026, 4, 5)
    assert calendario_escolar.domingo_pascua(2027) == date(2027, 3, 28)


def test_auto_en_api_y_override_manual(cliente, adulto, conn):
    reloj.fijar(momento("2026-12-25 10:00"))
    e = cliente.get("/api/estado").json()
    assert e["modo_dia"] == "auto" and e["tipo_dia_hoy"] == "festivo"
    assert cliente.get("/api/pantalla").json()["tipo_dia_hoy"] == "festivo"
    reloj.fijar(momento("2026-12-28 10:00"))
    assert cliente.get("/api/estado").json()["tipo_dia_hoy"] == "vacaciones"
    laura = next(r for r in cliente.get("/api/pantalla").json()["rutinas"] if r["id"] == "laura")
    assert laura["total"] == 5
    # el modo manual manda sobre el automático
    assert adulto.put("/api/modo-dia", json={"modo_dia": "cole"}).status_code == 200
    assert cliente.get("/api/estado").json()["tipo_dia_hoy"] == "cole"
    assert reglas.tipo_dia_hoy(conn) == "cole"
