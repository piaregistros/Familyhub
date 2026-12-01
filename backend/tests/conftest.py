import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import auth, reloj  # noqa: E402

MADRID = ZoneInfo("Europe/Madrid")
PIN = "2468"


def momento(texto: str) -> datetime:
    """'2026-12-01 10:00' en hora de Madrid."""
    return datetime.fromisoformat(texto).replace(tzinfo=MADRID)


@pytest.fixture(autouse=True)
def entorno(tmp_path, monkeypatch):
    # Aislamiento: ignorar cualquier FAMILYHUB_* del entorno (p. ej. /etc/familyhub.env cargado por actualizar.sh)
    import os

    for nombre in [n for n in os.environ if n.startswith("FAMILYHUB_")]:
        monkeypatch.delenv(nombre)
    monkeypatch.setenv("FAMILYHUB_DB", str(tmp_path / "test.db"))
    monkeypatch.setenv("FAMILYHUB_PIN_INICIAL", PIN)
    monkeypatch.setenv("FAMILYHUB_SEMILLA", "real")
    monkeypatch.setenv("FAMILYHUB_STATIC", str(tmp_path / "dist"))
    monkeypatch.setenv("FAMILYHUB_TZ", "Europe/Madrid")
    monkeypatch.delenv("FAMILYHUB_SECRET", raising=False)
    reloj.fijar(momento("2026-12-01 10:00"))  # martes
    auth.limitador.reiniciar()
    yield
    reloj.fijar(None)


@pytest.fixture
def cliente():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app, headers={"x-familyhub": "1"}) as c:
        yield c


@pytest.fixture
def adulto(cliente):
    r = cliente.post("/api/adulto", json={"pin": PIN})
    assert r.status_code == 200, r.text
    return cliente


@pytest.fixture
def conn():
    from app.db import conectar, migrar, transaccion
    from app.semilla import sembrar_si_vacia

    c = conectar()
    migrar(c)
    with transaccion(c):
        sembrar_si_vacia(c, "real")
    yield c
    c.close()
