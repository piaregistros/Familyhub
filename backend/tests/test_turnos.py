"""Turno de trabajo de Pablo desde el calendario iCal (fase 2)."""
from datetime import date

import pytest

from app import turnos

ICS = r"""BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Google Inc//Google Calendar 70.9054//EN
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261201
DTEND;VALUE=DATE:20261202
SUMMARY:Turno M + G1
DESCRIPTION:Turno: M\nGuardia localizada: G1\nPuesto: Hemodinámica\nFuente: rota
 torio 2026 (Perfusión).
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261202
DTEND;VALUE=DATE:20261203
SUMMARY:Guardia G2
DESCRIPTION:Turno: \nGuardia localizada: G2\nPuesto: Perfusión\nFuente: rotatorio
  2026 (Perfusión).
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261203
DTEND;VALUE=DATE:20261204
SUMMARY:Cumpleaños de Laura
DESCRIPTION:Fiesta
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261204
DTEND;VALUE=DATE:20261207
SUMMARY:Vacaciones
DESCRIPTION:Fuente: rotatorio 2026 (Perfusión).
END:VEVENT
BEGIN:VEVENT
DTSTART:20261208T070000Z
DTEND:20261208T140000Z
SUMMARY:Turno M
DESCRIPTION:Turno: M\nPuesto: Hemodinámica
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261209
DTEND;VALUE=DATE:20261210
SUMMARY:Dentista
DESCRIPTION:Revisión
END:VEVENT
END:VCALENDAR
"""


@pytest.fixture(autouse=True)
def limpia_cache():
    turnos.reiniciar_cache()
    yield
    turnos.reiniciar_cache()


def test_parsea_turnos_y_lineas_plegadas():
    eventos = turnos.parsear_ics(ICS)
    titulos = [e["titulo"] for e in eventos]
    assert titulos == ["Turno M + G1", "Guardia G2", "Vacaciones", "Turno M"]
    assert "rotatorio 2026" in eventos[0]["descripcion"]
    assert eventos[0]["inicio"] == date(2026, 12, 1) and eventos[0]["fin"] == date(2026, 12, 2)
    # varios días: DTEND exclusivo
    assert turnos.turno_del_dia(eventos, date(2026, 12, 6))["titulo"] == "Vacaciones"
    assert turnos.turno_del_dia(eventos, date(2026, 12, 7)) is None
    # con hora en UTC (08:00 Madrid)
    assert turnos.turno_del_dia(eventos, date(2026, 12, 8))["titulo"] == "Turno M"


def test_detalle_y_dia_libre():
    eventos = turnos.parsear_ics(ICS)
    hoy = turnos.turno_del_dia(eventos, date(2026, 12, 1))
    assert hoy == {"titulo": "Turno M + G1", "detalle": "Hemodinámica · Guardia localizada G1"}
    assert turnos.turno_del_dia(eventos, date(2026, 12, 3)) is None  # solo cumpleaños: libre
    assert turnos.turno_del_dia(eventos, date(2026, 12, 9)) is None  # dentista: libre


def test_api_sin_configurar(cliente, monkeypatch):
    monkeypatch.delenv("FAMILYHUB_TURNOS_ICS_URL", raising=False)
    for ruta in ("/api/estado", "/api/pantalla"):
        assert cliente.get(ruta).json()["turno_trabajo"] == {"configurado": False, "hoy": None, "manana": None}


def test_api_con_calendario(cliente, monkeypatch):
    monkeypatch.setenv("FAMILYHUB_TURNOS_ICS_URL", "https://calendar.example/privado.ics")
    llamadas = []

    def falsa(url):
        llamadas.append(url)
        return ICS

    monkeypatch.setattr(turnos, "descargar", falsa)
    datos = cliente.get("/api/pantalla").json()["turno_trabajo"]
    # reloj de tests: martes 2026-12-01
    assert datos["configurado"] is True
    assert datos["hoy"]["titulo"] == "Turno M + G1"
    assert datos["manana"]["titulo"] == "Guardia G2"
    assert cliente.get("/api/estado").json()["turno_trabajo"] == datos
    assert len(llamadas) == 1  # caché de 15 minutos
    assert "calendar.example" not in cliente.get("/api/pantalla").text


def test_fallo_de_red_silencioso(cliente, monkeypatch):
    monkeypatch.setenv("FAMILYHUB_TURNOS_ICS_URL", "https://calendar.example/privado.ics")

    def rota(url):
        raise OSError("sin red")

    monkeypatch.setattr(turnos, "descargar", rota)
    r = cliente.get("/api/pantalla")
    assert r.status_code == 200
    assert r.json()["turno_trabajo"] == {"configurado": False, "hoy": None, "manana": None}
