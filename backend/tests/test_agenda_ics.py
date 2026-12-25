"""Agenda desde el calendario iCal privado familiar."""
from datetime import date

import pytest

from app import agenda_ics

ICS = """BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Google Inc//Google Calendar 70.9054//EN
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261202
DTEND;VALUE=DATE:20261203
UID:todo-el-dia@google
SUMMARY:Excursión del cole
END:VEVENT
BEGIN:VEVENT
DTSTART:20261201T170000Z
DTEND:20261201T180000Z
UID:utc@google
SUMMARY:Natación de
  Laura
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Europe/Madrid:20261203T093000
DTEND;TZID=Europe/Madrid:20261203T101500
UID:local@google
SUMMARY:Dentista
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20200315
DTEND;VALUE=DATE:20200316
RRULE:FREQ=YEARLY
UID:cumple@google
SUMMARY:Cumpleaños de Álvaro
END:VEVENT
BEGIN:VEVENT
DTSTART:20261204T230000Z
DTEND:20261205T000000Z
UID:noche@google
SUMMARY:Llegada tarde
END:VEVENT
END:VCALENDAR
"""


@pytest.fixture(autouse=True)
def limpia(monkeypatch):
    agenda_ics.reiniciar_cache()
    monkeypatch.delenv("FAMILYHUB_AGENDA_ICS_URL", raising=False)
    yield
    agenda_ics.reiniciar_cache()


def _por_titulo(filas):
    return {f["titulo"]: f for f in filas}


def test_parser_todo_el_dia_utc_local_y_anual():
    filas = agenda_ics.parsear_agenda(ICS, date(2026, 11, 30), date(2026, 12, 6))
    t = _por_titulo(filas)
    assert t["Excursión del cole"]["fecha"] == "2026-12-02"
    assert t["Excursión del cole"]["hora_inicio"] is None
    # 17:00 UTC = 18:00 en Madrid (invierno); línea plegada unida
    assert t["Natación de Laura"]["fecha"] == "2026-12-01"
    assert t["Natación de Laura"]["hora_inicio"] == "18:00"
    assert t["Natación de Laura"]["hora_fin"] == "19:00"
    assert t["Dentista"]["hora_inicio"] == "09:30" and t["Dentista"]["hora_fin"] == "10:15"
    # 23:00 UTC del día 4 = 00:00 del día 5 en Madrid
    assert t["Llegada tarde"]["fecha"] == "2026-12-05" and t["Llegada tarde"]["hora_inicio"] == "00:00"
    assert all(f["origen"] == "ics" and f["id"].startswith("ics-") for f in filas)
    # determinista
    otra = agenda_ics.parsear_agenda(ICS, date(2026, 11, 30), date(2026, 12, 6))
    assert [f["id"] for f in filas] == [f["id"] for f in otra]

    marzo = agenda_ics.parsear_agenda(ICS, date(2027, 3, 1), date(2027, 3, 31))
    assert [(f["titulo"], f["fecha"]) for f in marzo] == [("Cumpleaños de Álvaro", "2027-03-15")]


def test_sin_configurar_no_cambia_nada(cliente):
    assert cliente.get("/api/eventos?desde=2026-11-30&hasta=2026-12-06").json() == []


def test_mezcla_en_api(cliente, adulto, monkeypatch):
    adulto.post("/api/eventos", json={"titulo": "Pediatra", "fecha": "2026-12-01", "hora_inicio": "16:00"})
    monkeypatch.setenv("FAMILYHUB_AGENDA_ICS_URL", "https://calendar.example/familia.ics")
    monkeypatch.setattr(agenda_ics.turnos, "descargar", lambda url: ICS)

    eventos = cliente.get("/api/eventos?desde=2026-11-30&hasta=2026-12-06").json()
    del_1 = [(e["titulo"], e["origen"]) for e in eventos if e["fecha"] == "2026-12-01"]
    assert del_1 == [("Pediatra", "local"), ("Natación de Laura", "ics")]
    assert any(e["titulo"] == "Excursión del cole" and e["origen"] == "ics" for e in eventos)

    estado = cliente.get("/api/estado").json()
    assert estado["semana"]["desde"] == "2026-11-30"
    assert any(e["origen"] == "ics" for e in estado["eventos"])
    assert any(e["origen"] == "local" for e in estado["eventos"])

    pantalla = cliente.get("/api/pantalla").json()["eventos"]
    assert any(e["titulo"] == "Dentista" and e["origen"] == "ics" and e["miembro_nombre"] is None for e in pantalla)
    assert "calendar.example" not in cliente.get("/api/pantalla").text


def test_fallo_de_red_silencioso(cliente, monkeypatch):
    monkeypatch.setenv("FAMILYHUB_AGENDA_ICS_URL", "https://calendar.example/familia.ics")

    def rota(url):
        raise OSError("sin red")

    monkeypatch.setattr(agenda_ics.turnos, "descargar", rota)
    r = cliente.get("/api/pantalla")
    assert r.status_code == 200 and r.json()["eventos"] == []
