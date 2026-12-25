"""Propuesta de menú semanal: IA local (Qwen en el Mac mini, API compatible con OpenAI) con respaldo
en un planificador automático local y determinista.

- Días de cole: almuerzo de cole + cena.
- Fines de semana, festivos y vacaciones escolares: comida + cena (sin almuerzo de cole).
- Se evita repetir platos de las 2 semanas anteriores y dentro de la misma semana.
- En días de turno largo (Turno MT, Turno T) o guardia de Pablo se priorizan los platos marcados como rápidos.

Proponer NO escribe nada en la base de datos: devuelve un borrador que un adulto revisa y aplica.
Solo biblioteca estándar.
"""
from __future__ import annotations

import json
import re
import sqlite3
import unicodedata
import urllib.request
from datetime import date, timedelta

from . import calendario_escolar, config, menu, reloj, turnos
from .db import subir_revision
from .reglas import ErrorRegla, _fecha

DIAS_HISTORIAL = 14
MAX_BYTES = 2 * 1024 * 1024
NOMBRES_DIA = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")


def _sin_acentos(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn").lower()


def es_turno_largo(titulo: str | None) -> bool:
    """True si el turno es largo o hay guardia: Turno MT, Turno T, Guardia… (Turno M solo no cuenta)."""
    if not titulo:
        return False
    t = _sin_acentos(titulo)
    if "guardia" in t or re.search(r"\bg[12]\b", t):
        return True
    return bool(re.search(r"\bturno\s*:?\s*(mt|t)\b", t))


def lunes_de_propuesta(valor) -> date:
    dia = _fecha(valor, "lunes") if valor else reloj.lunes_de(reloj.hoy())
    return reloj.lunes_de(dia)


def contexto_semana(conn: sqlite3.Connection, lunes: date) -> dict:
    domingo = lunes + timedelta(days=6)
    catalogo = [
        {"id": p["id"], "nombre": p["etiqueta"], "tipos": p["tipos"], "rapido": p["rapido"], "orden": p["orden"]}
        for p in menu.platos(conn)
    ]
    turnos_semana = turnos.turnos_en_rango(lunes, domingo)
    dias = []
    for i in range(7):
        d = lunes + timedelta(days=i)
        turno = (turnos_semana or {}).get(d.isoformat())
        tipo = calendario_escolar.tipo_dia_auto(d)
        dias.append({
            "fecha": d.isoformat(),
            "dia": NOMBRES_DIA[i],
            "tipo_dia": tipo,
            "cole": tipo == "cole",
            "turno": turno["titulo"] if turno else None,
            "turno_largo": es_turno_largo(turno["titulo"]) if turno else False,
        })
    desde = (lunes - timedelta(days=DIAS_HISTORIAL)).isoformat()
    hasta = (lunes - timedelta(days=1)).isoformat()
    historial: dict[str, list[str]] = {m: [] for m in menu.MOMENTOS}
    for m in menu.MOMENTOS:
        historial[m] = [
            f["opcion_id"] for f in conn.execute(
                f"SELECT opcion_id FROM {menu.TABLA_MOMENTO[m]} WHERE fecha BETWEEN ? AND ? ORDER BY fecha", (desde, hasta))
        ]
    return {
        "lunes": lunes.isoformat(),
        "dias": dias,
        "catalogo": catalogo,
        "historial": historial,
        "turnos_configurados": turnos_semana is not None,
    }


# --------------------------------------------------------------------------- planificador local

def _momentos_del_dia(dia: dict) -> tuple[str, ...]:
    return ("almuerzo", "cena") if dia["cole"] else ("comida", "cena")


def generar_local(ctx: dict, fijados: dict[tuple[str, str], str] | None = None) -> dict[str, dict[str, str | None]]:
    """Planificador determinista. ``fijados``: {(fecha, momento): plato_id} ya decididos (p. ej. por la IA)."""
    fijados = fijados or {}
    catalogo = ctx["catalogo"]
    recientes = {pid for lista in ctx["historial"].values() for pid in lista}
    ultima_vez: dict[str, int] = {}
    propuesta: dict[str, dict[str, str | None]] = {}
    usados_semana: set[str] = set()
    paso = 0
    for dia in ctx["dias"]:
        salida: dict[str, str | None] = {"almuerzo": None, "comida": None, "cena": None}
        for m in _momentos_del_dia(dia):
            fijo = fijados.get((dia["fecha"], m))
            if fijo:
                salida[m] = fijo
                usados_semana.add(fijo)
                ultima_vez[fijo] = paso
                paso += 1
                continue
            candidatos = [p for p in catalogo if m in p["tipos"]]
            if not candidatos:
                continue
            prefiere_rapido = m in ("comida", "cena") and dia["turno_largo"]

            def clave(p, prefiere_rapido=prefiere_rapido):
                return (
                    0 if (not prefiere_rapido or p["rapido"]) else 1,
                    1 if p["id"] in usados_semana else 0,
                    1 if p["id"] in recientes else 0,
                    ultima_vez.get(p["id"], -1),
                    p["orden"],
                    p["id"],
                )

            elegido = min(candidatos, key=clave)
            salida[m] = elegido["id"]
            usados_semana.add(elegido["id"])
            ultima_vez[elegido["id"]] = paso
            paso += 1
        propuesta[dia["fecha"]] = salida
    return propuesta


# --------------------------------------------------------------------------- IA local

def _pedir(url: str, datos: dict | None, timeout: float) -> dict:
    cuerpo = json.dumps(datos).encode("utf-8") if datos is not None else None
    peticion = urllib.request.Request(
        url, data=cuerpo, method="POST" if datos is not None else "GET",
        headers={"Content-Type": "application/json", "Accept": "application/json", "User-Agent": "FamilyHub"},
    )
    with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
        return json.loads(respuesta.read(MAX_BYTES).decode("utf-8", errors="replace"))


def _modelo(url: str, timeout: float) -> str:
    modelo = config.ia_modelo()
    if modelo:
        return modelo
    datos = _pedir(f"{url}/models", None, min(timeout, 5))
    lista = datos.get("data") if isinstance(datos, dict) else None
    if isinstance(lista, list):
        for m in lista:
            if isinstance(m, dict) and m.get("id"):
                return str(m["id"])
    raise ValueError("La IA local no devolvió ningún modelo")


def _prompt(ctx: dict) -> list[dict]:
    nombres = {p["id"]: p["nombre"] for p in ctx["catalogo"]}
    historial = {
        m: [nombres.get(pid, pid) for pid in dict.fromkeys(ids)] for m, ids in ctx["historial"].items()
    }
    datos = {
        "catalogo": [{"id": p["id"], "nombre": p["nombre"], "tipos": p["tipos"], "rapido": p["rapido"]} for p in ctx["catalogo"]],
        "usados_ultimas_2_semanas": historial,
        "dias": [
            {"fecha": d["fecha"], "dia": d["dia"], "tipo_dia": d["tipo_dia"], "turno_pablo": d["turno"]}
            for d in ctx["dias"]
        ],
    }
    sistema = (
        "Eres el planificador de menús de una familia. Responde SOLO con un objeto JSON válido, sin texto adicional, "
        "con esta forma exacta: {\"dias\": [{\"fecha\": \"YYYY-MM-DD\", \"almuerzo\": \"id|null\", "
        "\"comida\": \"id|null\", \"cena\": \"id|null\"}], \"resumen\": \"frase corta en español\"}. "
        "Reglas: en días de cole (tipo_dia = cole) propón almuerzo (plato con tipo almuerzo) y cena (plato con tipo cena), "
        "y comida = null. En finde, festivo o vacaciones propón comida (tipo comida) y cena (tipo cena), y almuerzo = null. "
        "Usa solo ids del catálogo. Varía los platos y evita repetir los usados en las últimas 2 semanas. "
        "Si Pablo tiene Turno MT, Turno T o Guardia, prioriza cenas con rapido = true."
    )
    return [
        {"role": "system", "content": sistema},
        {"role": "user", "content": json.dumps(datos, ensure_ascii=False)},
    ]


def _extraer_json(texto: str) -> dict:
    texto = re.sub(r"<think>.*?</think>", "", texto or "", flags=re.S).strip()
    texto = re.sub(r"^```(?:json)?\s*|\s*```$", "", texto.strip(), flags=re.I)
    try:
        datos = json.loads(texto)
    except ValueError:
        inicio, fin = texto.find("{"), texto.rfind("}")
        if inicio < 0 or fin <= inicio:
            raise ValueError("La IA no devolvió JSON") from None
        datos = json.loads(texto[inicio:fin + 1])
    if not isinstance(datos, dict) or not isinstance(datos.get("dias"), list):
        raise ValueError("JSON de la IA sin lista de días")
    return datos


def pedir_ia(ctx: dict) -> tuple[dict, str]:
    url = config.ia_url()
    timeout = config.ia_timeout()
    modelo = _modelo(url, timeout)
    respuesta = _pedir(f"{url}/chat/completions", {
        "model": modelo,
        "messages": _prompt(ctx),
        "temperature": 0.4,
        "stream": False,
    }, timeout)
    contenido = respuesta["choices"][0]["message"]["content"]
    if isinstance(contenido, list):  # algunos servidores devuelven partes
        contenido = "".join(p.get("text", "") for p in contenido if isinstance(p, dict))
    return _extraer_json(str(contenido)), modelo


def _validar_ia(ctx: dict, datos: dict) -> tuple[dict[tuple[str, str], str], int]:
    """Se queda solo con los ids que existen y tienen el tipo correcto, en el momento que toca ese día."""
    catalogo = {p["id"]: p for p in ctx["catalogo"]}
    por_fecha = {d["fecha"]: d for d in ctx["dias"]}
    fijados: dict[tuple[str, str], str] = {}
    descartados = 0
    for entrada in datos.get("dias", []):
        if not isinstance(entrada, dict):
            continue
        dia = por_fecha.get(str(entrada.get("fecha", "")))
        if not dia:
            continue
        permitidos = _momentos_del_dia(dia)
        for m in menu.MOMENTOS:
            valor = entrada.get(m)
            if valor in (None, "", "null"):
                continue
            if m not in permitidos:
                descartados += 1
                continue
            plato = catalogo.get(str(valor))
            if not plato or m not in plato["tipos"] or (dia["fecha"], m) in fijados:
                descartados += 1
                continue
            fijados[(dia["fecha"], m)] = plato["id"]
    return fijados, descartados


# --------------------------------------------------------------------------- API

def proponer(conn: sqlite3.Connection, lunes_valor) -> dict:
    lunes = lunes_de_propuesta(lunes_valor)
    ctx = contexto_semana(conn, lunes)
    origen, modelo, nota = "local", None, ""
    fijados: dict[tuple[str, str], str] = {}
    resumen_ia = ""
    if config.ia_url():
        try:
            datos, modelo = pedir_ia(ctx)
            fijados, descartados = _validar_ia(ctx, datos)
            if not fijados:
                raise ValueError("La IA no propuso ningún plato válido")
            origen = "ia"
            resumen_ia = str(datos.get("resumen") or "").strip()[:300]
            if descartados:
                nota = f"La IA propuso {descartados} hueco(s) no válidos; se completaron con el planificador automático. "
        except Exception:  # apagado, timeout, JSON inválido…: planificador local
            origen, modelo, fijados = "local", None, {}
            nota = "La IA local no respondió correctamente; propuesta del planificador automático. "
    else:
        nota = "IA local no configurada; propuesta del planificador automático. "
    propuesta = generar_local(ctx, fijados)
    cole = sum(1 for d in ctx["dias"] if d["cole"])
    largos = [d["dia"] for d in ctx["dias"] if d["turno_largo"]]
    nota += f"{cole} día(s) de cole con almuerzo. "
    if ctx["turnos_configurados"]:
        nota += ("Turno largo o guardia de Pablo: " + ", ".join(largos) + " (cenas rápidas). ") if largos else "Sin turnos largos ni guardias de Pablo esta semana. "
    else:
        nota += "Turnos de Pablo no disponibles. "
    if resumen_ia:
        nota += resumen_ia
    return {
        "lunes": lunes.isoformat(),
        "origen": origen,
        "modelo": modelo if origen == "ia" else None,
        "nota": nota.strip(),
        "dias": [
            {"fecha": d["fecha"], "tipo_dia": d["tipo_dia"], "turno": d["turno"], **propuesta[d["fecha"]]}
            for d in ctx["dias"]
        ],
    }


def aplicar(conn: sqlite3.Connection, datos: dict) -> dict:
    """Guarda de golpe la semana propuesta (una transacción). Un momento a null se deja como está."""
    lunes = lunes_de_propuesta(datos.get("lunes"))
    dias = datos.get("dias")
    if not isinstance(dias, list) or not dias:
        raise ErrorRegla("La propuesta no tiene días")
    domingo = lunes + timedelta(days=6)
    catalogo = {p["id"]: p for p in menu.platos(conn)}
    cambios = []
    for entrada in dias:
        if not isinstance(entrada, dict):
            raise ErrorRegla("Día de la propuesta no válido")
        fecha = _fecha(entrada.get("fecha"))
        if not lunes <= fecha <= domingo:
            raise ErrorRegla("La propuesta tiene días fuera de esa semana")
        for m in menu.MOMENTOS:
            plato_id = entrada.get(m)
            if plato_id in (None, ""):
                continue
            plato = catalogo.get(str(plato_id))
            if not plato:
                raise ErrorRegla("La propuesta usa un plato que ya no existe", 404)
            if m not in plato["tipos"]:
                raise ErrorRegla(f"«{plato['etiqueta']}» no es un plato de {m}")
            cambios.append((fecha.isoformat(), m, plato["id"]))
    for fecha, m, plato_id in cambios:
        tabla = menu.TABLA_MOMENTO[m]
        conn.execute(
            f"INSERT INTO {tabla} (fecha, opcion_id) VALUES (?, ?) ON CONFLICT(fecha) DO UPDATE SET opcion_id = excluded.opcion_id",
            (fecha, plato_id),
        )
    subir_revision(conn)
    return {"aplicados": len(cambios), "lunes": lunes.isoformat()}
