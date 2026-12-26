import json
from urllib.error import HTTPError, URLError

import pytest

from app import brain_bridge

TOKEN = "token-familia-secreto-xyz"


class _Respuesta:
    def __init__(self, datos):
        self._datos = json.dumps(datos).encode("utf-8")

    def read(self, _n=None):
        return self._datos

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def _alerta():
    return {
        "items": [
            {
                "document_id": "doc-1",
                "titulo": "ITV RAV4",
                "fecha": "2027-01-01",
                "dias_restantes": 6,
                "tipo": "vencimiento",
                "urgencia": "alta",
                "emisor": "ITV Murcia",
                "ambito": "familia",
                "doc_type": "contrato",
            }
        ],
        "count": 1,
        "dias": 30,
        "resumen": {"alta": 1, "media": 0, "baja": 0},
    }


@pytest.fixture(autouse=True)
def _limpiar(monkeypatch):
    brain_bridge.limpiar_cache()
    monkeypatch.delenv("BRAIN_API_URL", raising=False)
    monkeypatch.delenv("BRAIN_API_TOKEN", raising=False)
    monkeypatch.delenv("BRAIN_API_TIMEOUT", raising=False)
    yield
    brain_bridge.limpiar_cache()


def test_sin_configurar_degrada_en_silencio(cliente):
    r = cliente.get("/api/brain/alertas")
    assert r.status_code == 200
    datos = r.json()
    assert datos["configured"] is False
    assert datos["disponible"] is False
    assert datos["items"] == []
    assert datos["resumen"] == {"total": 0, "alta": 0, "media": 0, "baja": 0}


def test_exito_mockeado_no_expone_el_token(cliente, monkeypatch):
    monkeypatch.setenv("BRAIN_API_URL", "http://brain.local:8095")
    monkeypatch.setenv("BRAIN_API_TOKEN", TOKEN)
    visto = {}

    def falso(peticion, timeout=None):
        visto["url"] = peticion.full_url
        visto["auth"] = peticion.get_header("Authorization")
        visto["timeout"] = timeout
        cuerpo = _alerta()
        cuerpo["items"][0]["titulo"] = f"ITV {TOKEN}"
        return _Respuesta(cuerpo)

    monkeypatch.setattr(brain_bridge.urllib.request, "urlopen", falso)
    r = cliente.get("/api/brain/alertas?dias=30&tipo=todos")
    assert r.status_code == 200
    datos = r.json()
    assert datos["configured"] is True
    assert datos["disponible"] is True
    assert datos["items"][0]["document_id"] == "doc-1"
    assert datos["resumen"]["alta"] == 1
    assert datos["resumen"]["total"] == 1
    assert TOKEN not in r.text
    assert visto["auth"] == f"Bearer {TOKEN}"
    assert visto["url"].startswith("http://brain.local:8095/api/v1/bridge/familyhub/alertas?")
    assert "dias=30" in visto["url"]
    assert "tipo=todos" in visto["url"]
    assert visto["timeout"] == 4


def test_timeout_degrada_sin_romper(cliente, monkeypatch):
    monkeypatch.setenv("BRAIN_API_URL", "http://brain.local:8095")
    monkeypatch.setenv("BRAIN_API_TOKEN", TOKEN)

    def falso(peticion, timeout=None):
        raise TimeoutError("timed out")

    monkeypatch.setattr(brain_bridge.urllib.request, "urlopen", falso)
    r = cliente.get("/api/brain/alertas")
    assert r.status_code == 200
    datos = r.json()
    assert datos["configured"] is True
    assert datos["disponible"] is False
    assert datos["items"] == []
    assert "tiempo" in datos["error"]
    assert TOKEN not in r.text


def test_error_http_degrada(cliente, monkeypatch):
    monkeypatch.setenv("BRAIN_API_URL", "http://brain.local:8095")
    monkeypatch.setenv("BRAIN_API_TOKEN", TOKEN)

    def falso(peticion, timeout=None):
        raise HTTPError(peticion.full_url, 503, "unavailable", hdrs=None, fp=None)

    monkeypatch.setattr(brain_bridge.urllib.request, "urlopen", falso)
    r = cliente.get("/api/brain/alertas")
    assert r.status_code == 200
    datos = r.json()
    assert datos["disponible"] is False
    assert "503" in datos["error"]
    assert TOKEN not in r.text


def test_urlerror_degrada(cliente, monkeypatch):
    monkeypatch.setenv("BRAIN_API_URL", "http://brain.local:8095")
    monkeypatch.setenv("BRAIN_API_TOKEN", TOKEN)

    def falso(peticion, timeout=None):
        raise URLError("conexión rechazada")

    monkeypatch.setattr(brain_bridge.urllib.request, "urlopen", falso)
    r = cliente.get("/api/brain/alertas")
    assert r.status_code == 200
    assert r.json()["disponible"] is False
    assert TOKEN not in r.text


def test_cache_evita_segunda_consulta(cliente, monkeypatch):
    monkeypatch.setenv("BRAIN_API_URL", "http://brain.local:8095")
    monkeypatch.setenv("BRAIN_API_TOKEN", TOKEN)
    llamadas = {"n": 0}

    def falso(peticion, timeout=None):
        llamadas["n"] += 1
        return _Respuesta(_alerta())

    monkeypatch.setattr(brain_bridge.urllib.request, "urlopen", falso)
    assert cliente.get("/api/brain/alertas").json()["disponible"] is True
    assert cliente.get("/api/brain/alertas").json()["disponible"] is True
    assert llamadas["n"] == 1
    assert cliente.get("/api/brain/alertas?refrescar=true").json()["disponible"] is True
    assert llamadas["n"] == 2


def test_tipo_invalido(cliente):
    r = cliente.get("/api/brain/alertas?tipo=otro")
    assert r.status_code == 422
