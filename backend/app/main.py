"""API REST de Family Hub y servidor de la interfaz ya compilada (``dist/``), todo en un único servicio."""
from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import asynccontextmanager
from datetime import date, timedelta
from typing import Any

from fastapi import Body, Depends, FastAPI, Query, Request, Response
from fastapi.responses import FileResponse, JSONResponse

from . import agenda_ics, auth, brain_bridge, config, copias, familystars, estado, ia_menu, menu, reglas, reloj, seed_platos, turnos
from .db import conectar, migrar, revision, transaccion, version_esquema
from .semilla import sembrar_si_vacia

VERSION = "1.0.0"


def preparar_base() -> None:
    conn = conectar()
    try:
        migrar(conn)
        with transaccion(conn):
            sembrar_si_vacia(conn, config.semilla())
            auth.asegurar_pin_inicial(conn)
            auth.secreto(conn)
    finally:
        conn.close()


@asynccontextmanager
async def ciclo(_: FastAPI):
    preparar_base()
    yield


app = FastAPI(title="Family Hub", version=VERSION, lifespan=ciclo, docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)


# --------------------------------------------------------------------------- infraestructura

def get_conn() -> Iterator[sqlite3.Connection]:
    conn = conectar()
    try:
        yield conn
    finally:
        conn.close()


def ip_cliente(request: Request) -> str:
    return (
        request.headers.get("cf-connecting-ip")
        or (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
        or (request.client.host if request.client else "desconocida")
    )


def es_adulto(request: Request, conn: sqlite3.Connection) -> dict | None:
    return auth.token_valido(conn, request.cookies.get(auth.COOKIE))


def requiere_adulto(request: Request, conn: sqlite3.Connection = Depends(get_conn)) -> sqlite3.Connection:
    if not es_adulto(request, conn):
        raise auth.PinError("Hace falta el PIN de adulto", 401)
    return conn


@app.exception_handler(reglas.ErrorRegla)
async def _error_regla(_: Request, exc: reglas.ErrorRegla):
    return JSONResponse({"detail": exc.mensaje}, status_code=exc.estado)


@app.exception_handler(auth.PinError)
async def _error_pin(_: Request, exc: auth.PinError):
    return JSONResponse({"detail": exc.mensaje, "pin": True}, status_code=exc.estado)


@app.middleware("http")
async def cabeceras(request: Request, call_next):
    # Protección CSRF sencilla: toda escritura en la API debe llevar esta cabecera (un formulario de otra web no puede).
    if request.url.path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS"):
        if request.headers.get("x-familyhub") != "1":
            return JSONResponse({"detail": "Petición no permitida"}, status_code=403)
    respuesta = await call_next(request)
    respuesta.headers.setdefault("X-Content-Type-Options", "nosniff")
    respuesta.headers.setdefault("Referrer-Policy", "same-origin")
    if request.url.path.startswith("/api/"):
        respuesta.headers.setdefault("Cache-Control", "no-store")
    return respuesta


def _ok(**extra: Any) -> dict:
    return {"ok": True, **extra}


# --------------------------------------------------------------------------- lectura

@app.get("/api/salud")
def salud(conn: sqlite3.Connection = Depends(get_conn)):
    conn.execute("SELECT 1").fetchone()
    return {"ok": True, "version": VERSION, "esquema": conn.execute("PRAGMA user_version").fetchone()[0], "esquema_esperado": version_esquema()}


@app.get("/api/revision")
def ver_revision(conn: sqlite3.Connection = Depends(get_conn)):
    from .db import revision

    return {"revision": revision(conn), "hoy": reloj.hoy().isoformat()}


@app.get("/api/estado")
def ver_estado(request: Request, semana: str | None = None, conn: sqlite3.Connection = Depends(get_conn)):
    dia = None
    if semana:
        try:
            dia = date.fromisoformat(semana)
        except ValueError:
            raise reglas.ErrorRegla("La semana debe ser una fecha AAAA-MM-DD") from None
    return estado.estado(conn, dia, adulto=bool(es_adulto(request, conn)))


@app.get("/api/movimientos")
def ver_movimientos(miembro_id: str | None = None, limite: int = Query(100, ge=1, le=500), conn: sqlite3.Connection = Depends(get_conn)):
    return estado.movimientos(conn, miembro_id, limite)


@app.get("/api/canjes")
def ver_canjes(miembro_id: str | None = None, limite: int = Query(100, ge=1, le=500), conn: sqlite3.Connection = Depends(get_conn)):
    return estado.canjes(conn, miembro_id, limite)


# --------------------------------------------------------------------------- PIN de adulto

@app.get("/api/adulto")
def ver_adulto(request: Request, conn: sqlite3.Connection = Depends(get_conn)):
    sesion = es_adulto(request, conn)
    return {"activo": bool(sesion), "expira": sesion["expira"] if sesion else None, "pin_configurado": auth.pin_configurado(conn)}


@app.post("/api/adulto")
def entrar_adulto(request: Request, response: Response, datos: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn)):
    auth.comprobar_pin(conn, str(datos.get("pin", "")), ip_cliente(request))
    token = auth.crear_token(conn)
    response.set_cookie(
        auth.COOKIE, token, max_age=config.minutos_sesion_adulto() * 60, httponly=True,
        samesite="strict", secure=config.cookie_segura(), path="/",
    )
    return _ok(minutos=config.minutos_sesion_adulto(), pin_inicial=auth.pin_es_inicial(conn))


@app.delete("/api/adulto")
def salir_adulto(response: Response):
    response.delete_cookie(auth.COOKIE, path="/")
    return _ok()


@app.put("/api/adulto/pin")
def cambiar_pin(request: Request, response: Response, datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    auth.comprobar_pin(conn, str(datos.get("actual", "")), ip_cliente(request))
    with transaccion(conn):
        auth.establecer_pin(conn, str(datos.get("nuevo", "")))
    response.set_cookie(
        auth.COOKIE, auth.crear_token(conn), max_age=config.minutos_sesion_adulto() * 60, httponly=True,
        samesite="strict", secure=config.cookie_segura(), path="/",
    )
    return _ok()


# --------------------------------------------------------------------------- tareas (marcar: abierto)

@app.post("/api/tareas/{tarea_id}/marcar")
def marcar(tarea_id: str, datos: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn)):
    with transaccion(conn):
        resultado = reglas.marcar_tarea(conn, tarea_id, bool(datos.get("hecha")))
    return _ok(**resultado)


@app.post("/api/rutinas/reiniciar")
def reiniciar(conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(reiniciadas=reglas.reiniciar_rutinas_hoy(conn))


@app.post("/api/tareas")
def nueva_tarea(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(id=reglas.crear_tarea(conn, datos))


@app.put("/api/tareas/{tarea_id}")
def cambiar_tarea(tarea_id: str, datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.editar_tarea(conn, tarea_id, datos)
    return _ok()


@app.delete("/api/tareas/{tarea_id}")
def borrar_tarea(tarea_id: str, conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.eliminar_tarea(conn, tarea_id)
    return _ok()


# --------------------------------------------------------------------------- miembros y puntos

@app.post("/api/miembros")
def nuevo_miembro(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(id=reglas.crear_miembro(conn, datos))


@app.put("/api/miembros/{miembro_id}")
def cambiar_miembro(miembro_id: str, datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.editar_miembro(conn, miembro_id, datos)
    return _ok()


@app.delete("/api/miembros/{miembro_id}")
def borrar_miembro(miembro_id: str, destino: str | None = None, conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(**reglas.eliminar_miembro(conn, miembro_id, destino))


@app.post("/api/movimientos")
def ajuste(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    puntos = datos.get("puntos")
    if isinstance(puntos, bool) or not isinstance(puntos, int):
        raise reglas.ErrorRegla("El ajuste debe ser un número entero")
    with transaccion(conn):
        return _ok(id=reglas.ajustar_puntos(conn, str(datos.get("miembro_id", "")), puntos, str(datos.get("nota", ""))))


# --------------------------------------------------------------------------- recompensas

@app.post("/api/recompensas")
def nueva_recompensa(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(id=reglas.crear_recompensa(conn, datos))


@app.put("/api/recompensas/{recompensa_id}")
def cambiar_recompensa(recompensa_id: str, datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.editar_recompensa(conn, recompensa_id, datos)
    return _ok()


@app.delete("/api/recompensas/{recompensa_id}")
def borrar_recompensa(recompensa_id: str, conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.eliminar_recompensa(conn, recompensa_id)
    return _ok()


@app.post("/api/canjes")
def nuevo_canje(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(**reglas.canjear(conn, str(datos.get("recompensa_id", "")), str(datos.get("miembro_id", ""))))


@app.post("/api/canjes/{canje_id}/anular")
def anular(canje_id: int, conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.anular_canje(conn, canje_id)
    return _ok()


# --------------------------------------------------------------------------- menús

@app.put("/api/opciones/desayuno")
def opciones_desayuno(datos: list[dict] = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.guardar_opciones(conn, "opcion_desayuno", datos)
    return _ok()


@app.put("/api/opciones/cena")
def opciones_cena(datos: list[dict] = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.guardar_opciones(conn, "opcion_cena", datos)
    return _ok()


@app.put("/api/desayunos")
def desayuno(datos: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn)):
    with transaccion(conn):
        reglas.elegir_desayuno(conn, str(datos.get("miembro_id", "")), str(datos.get("opcion_id", "")), datos.get("fecha"))
    return _ok()


@app.put("/api/cenas")
def cena(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.planificar_cena(conn, str(datos.get("fecha", "")), datos.get("opcion_id"))
    return _ok()


# --------------------------------------------------------------------------- agenda

@app.get("/api/eventos")
def ver_eventos(desde: str, hasta: str, conn: sqlite3.Connection = Depends(get_conn)):
    locales = [dict(f) for f in conn.execute(
        "SELECT * FROM evento WHERE fecha BETWEEN ? AND ? ORDER BY fecha, COALESCE(hora_inicio, '00:00')", (desde, hasta)
    )]
    try:
        d1, d2 = date.fromisoformat(desde), date.fromisoformat(hasta)
    except ValueError:
        raise reglas.ErrorRegla("Las fechas deben tener el formato AAAA-MM-DD") from None
    return agenda_ics.mezclar(locales, d1, d2)


@app.post("/api/eventos")
def nuevo_evento(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(id=reglas.crear_evento(conn, datos))


@app.put("/api/eventos/{evento_id}")
def cambiar_evento(evento_id: str, datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.editar_evento(conn, evento_id, datos)
    return _ok()


@app.delete("/api/eventos/{evento_id}")
def borrar_evento(evento_id: str, conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        reglas.eliminar_evento(conn, evento_id)
    return _ok()


# --------------------------------------------------------------------------- disposición, copias

@app.put("/api/disposicion")
def disposicion(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return reglas.guardar_disposicion(conn, datos)


@app.get("/api/exportar")
def exportar(conn: sqlite3.Connection = Depends(requiere_adulto)):
    nombre = f"familyhub-{reloj.hoy().isoformat()}.json"
    return JSONResponse(copias.exportar(conn), headers={"Content-Disposition": f'attachment; filename="{nombre}"'})


@app.post("/api/importar")
def importar(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(cuentas=copias.importar(conn, datos))


@app.post("/api/importar-navegador")
def importar_navegador(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    copia = copias.convertir_navegador(datos)
    with transaccion(conn):
        return _ok(cuentas=copias.importar(conn, copia))


# --------------------------------------------------------------------------- planificador de comidas

def _semana_param(semana: str | None) -> str | None:
    if semana:
        try:
            date.fromisoformat(semana)
        except ValueError:
            raise reglas.ErrorRegla("La semana debe ser una fecha AAAA-MM-DD") from None
    return semana


@app.get("/api/menu")
def ver_menu(semana: str | None = None, conn: sqlite3.Connection = Depends(get_conn)):
    return menu.semana_menu(conn, _semana_param(semana))


@app.put("/api/menu")
def planificar_menu(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        menu.planificar(
            conn, str(datos.get("fecha", "")), str(datos.get("momento", "")), datos.get("plato_id"),
            datos.get("por_persona"),
        )
    return _ok()


@app.put("/api/menu/presencia")
def presencia_menu(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        menu.marcar_presencia(
            conn, str(datos.get("fecha", "")), str(datos.get("miembro_id", "")), str(datos.get("momento", "")),
            bool(datos.get("en_casa", True)),
        )
    return _ok()


@app.post("/api/menu/proponer")
def proponer_menu(datos: dict = Body(default={}), conn: sqlite3.Connection = Depends(requiere_adulto)):
    """Borrador de menú semanal (IA local Qwen o planificador automático). No guarda nada."""
    return ia_menu.proponer(conn, datos.get("lunes"))


@app.post("/api/menu/aplicar-propuesta")
def aplicar_propuesta(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(**ia_menu.aplicar(conn, datos))


@app.post("/api/menu/copiar-semana-anterior")
def copiar_menu(datos: dict = Body(default={}), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        resultado = menu.copiar_semana(conn, _semana_param(datos.get("semana")), bool(datos.get("sobrescribir")))
    return _ok(**resultado)


@app.get("/api/platos")
def ver_platos(conn: sqlite3.Connection = Depends(get_conn)):
    return menu.platos(conn)


@app.post("/api/platos")
def crear_plato(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        id_ = menu.guardar_plato(conn, None, datos)
    return _ok(id=id_)


@app.put("/api/platos/{plato_id}")
def editar_plato(plato_id: str, datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        menu.guardar_plato(conn, plato_id, datos)
    return _ok()


@app.delete("/api/platos/{plato_id}")
def borrar_plato(plato_id: str, conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        menu.borrar_plato(conn, plato_id)
    return _ok()

@app.post("/api/platos/importar-catalogo-base")
def importar_catalogo_base_platos(conn: sqlite3.Connection = Depends(requiere_adulto)):
    """Importa de forma idempotente el catálogo inicial de platos españoles sin sobrescribir los existentes."""
    with transaccion(conn):
        res = seed_platos.importar_catalogo_base(conn)
    return _ok(insertados=res["insertados"], omitidos=res["omitidos"], total=res["total"])


# --------------------------------------------------------------------------- lista de la compra

@app.get("/api/compra")
def ver_compra(semana: str | None = None, conn: sqlite3.Connection = Depends(get_conn)):
    return menu.lista_compra(conn, _semana_param(semana))


@app.post("/api/compra")
def anadir_compra(datos: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn)):
    with transaccion(conn):
        id_ = menu.anadir_manual(conn, datos)
    return _ok(id=id_)


@app.put("/api/compra/marcar")
def marcar_compra(datos: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn)):
    with transaccion(conn):
        menu.marcar_compra(conn, _semana_param(datos.get("semana")), str(datos.get("clave", "")), bool(datos.get("comprado", True)))
    return _ok()


@app.post("/api/compra/quitar")
def quitar_compra(datos: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn)):
    with transaccion(conn):
        menu.quitar_articulo(conn, _semana_param(datos.get("semana")), str(datos.get("clave", "")))
    return _ok()


@app.post("/api/compra/limpiar")
def limpiar_compra(datos: dict = Body(default={}), conn: sqlite3.Connection = Depends(get_conn)):
    with transaccion(conn):
        n = menu.limpiar_comprados(conn, _semana_param(datos.get("semana")))
    return _ok(quitados=n)


# --------------------------------------------------------------------------- tipo de día

@app.put("/api/modo-dia")
def cambiar_modo_dia(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(**reglas.guardar_modo_dia(conn, datos.get("modo_dia")))


# --------------------------------------------------------------------------- vista de pantalla (solo lectura)

@app.get("/api/pantalla")
def ver_pantalla(conn: sqlite3.Connection = Depends(get_conn)):
    """Datos para la vista de pared (/pantalla): rutinas de hoy de los niños (solo las que aplican al tipo de día),
    desayunos, menú de hoy, mañana y la semana, agenda de hoy y próximos días, y la compra pendiente. Solo lectura."""
    hoy = reloj.hoy()
    manana = hoy + timedelta(days=1)
    semana_hoy = menu.semana_menu(conn, hoy.isoformat())
    semanas = {semana_hoy["semana"]["desde"]: semana_hoy}
    semana_manana = menu.semana_menu(conn, manana.isoformat())
    semanas.setdefault(semana_manana["semana"]["desde"], semana_manana)
    compra = menu.lista_compra(conn, hoy.isoformat())

    def dia_de(d):
        for datos in semanas.values():
            for x in datos["dias"]:
                if x["fecha"] == d.isoformat():
                    return x
        return None

    dias_semana = list(semana_hoy["dias"])
    platos = {p["id"]: {"etiqueta": p["etiqueta"], "icono": p["icono"]} for s in semanas.values() for p in s["platos"]}

    tipo_hoy = reglas.tipo_dia_hoy(conn, hoy)
    saldos = reglas.saldos(conn)
    rutinas = []
    for m in conn.execute("SELECT * FROM miembro WHERE activo = 1 AND rutinas = 1 ORDER BY orden, nombre"):
        tareas = []
        for t in conn.execute("SELECT * FROM tarea WHERE activa = 1 AND miembro_id = ? ORDER BY orden, titulo", (m["id"],)):
            if not reglas.tarea_aplica(t["tipo_dia"], tipo_hoy):
                continue
            tareas.append({
                "id": t["id"],
                "titulo": t["titulo"],
                "franja": t["franja"],
                "puntos": t["puntos"],
                "tipo_dia": t["tipo_dia"],
                "hecha": reglas.hecha_vigente(conn, t, hoy) is not None,
            })
        rutinas.append({
            "id": m["id"],
            "nombre": m["nombre"],
            "avatar": m["avatar"],
            "color": m["color"],
            "rol": m["rol"],
            "puntos": saldos.get(m["id"], 0),
            "hechas": sum(1 for t in tareas if t["hecha"]),
            "total": len(tareas),
            "tareas": tareas,
        })

    opciones_desayuno = {f["id"]: dict(f) for f in conn.execute("SELECT * FROM opcion_desayuno ORDER BY orden")}
    por_defecto = next((o for o in opciones_desayuno.values() if o["por_defecto"]), None) or next(iter(opciones_desayuno.values()), None)
    elegidos = {
        f["miembro_id"]: f["opcion_id"]
        for f in conn.execute("SELECT miembro_id, opcion_id FROM desayuno WHERE fecha = ?", (hoy.isoformat(),))
    }
    desayunos = []
    for m in conn.execute("SELECT * FROM miembro WHERE activo = 1 AND desayuno = 1 ORDER BY orden, nombre"):
        elegido = elegidos.get(m["id"])
        opcion = opciones_desayuno.get(elegido) if elegido else por_defecto
        desayunos.append({
            "miembro_id": m["id"],
            "nombre": m["nombre"],
            "avatar": m["avatar"],
            "opcion": opcion["etiqueta"] if opcion else None,
            "icono": opcion["icono"] if opcion else None,
            "elegido": bool(elegido and elegido in opciones_desayuno),
        })

    hasta = hoy + timedelta(days=7)
    eventos = [
        dict(f)
        for f in conn.execute(
            "SELECT e.id, e.titulo, e.miembro_id, mi.nombre AS miembro_nombre, e.fecha, e.hora_inicio, e.hora_fin"
            " FROM evento e LEFT JOIN miembro mi ON mi.id = e.miembro_id"
            " WHERE e.fecha BETWEEN ? AND ? ORDER BY e.fecha, COALESCE(e.hora_inicio, '00:00'), e.titulo",
            (hoy.isoformat(), hasta.isoformat()),
        )
    ]
    eventos = agenda_ics.mezclar(eventos, hoy, hasta)
    for e in eventos:
        e.setdefault("miembro_nombre", None)

    return {
        "modo_dia": reglas.modo_dia(conn),
        "tipo_dia_hoy": tipo_hoy,
        "rutinas": rutinas,
        "desayunos": desayunos,
        "eventos": eventos,
        "turno_trabajo": turnos.turno_trabajo(),
        "hoy": hoy.isoformat(),
        "manana": manana.isoformat(),
        "ahora": reloj.ahora().isoformat(timespec="minutes"),
        "revision": revision(conn),
        "personas": semana_hoy["personas"],
        "platos": platos,
        "dia_hoy": dia_de(hoy),
        "dia_manana": dia_de(manana),
        "semana": {"desde": semana_hoy["semana"]["desde"], "dias": dias_semana},
        "compra": {
            "pendientes": compra["pendientes"],
            "articulos": [a["nombre"] for a in compra["articulos"] if not a["comprado"]][:12],
        },
        "estrellas": familystars.metas(conn),
        "happy_rush": familystars.estado_rush(conn),
    }



# --------------------------------------------------------------------------- FamilyStars


@app.put("/api/estrellas/{miembro_id}")
def cambiar_meta_estrellas(miembro_id: str, datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(meta=familystars.editar_meta(conn, miembro_id, datos))


@app.post("/api/estrellas/{miembro_id}/canjear")
def canjear_meta_estrellas(miembro_id: str, conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(**familystars.canjear_meta(conn, miembro_id))


@app.put("/api/happy-rush/tareas")
def cambiar_tareas_rush(datos: dict = Body(...), conn: sqlite3.Connection = Depends(requiere_adulto)):
    with transaccion(conn):
        return _ok(personas=familystars.editar_rush(conn, datos))


# Arrancar, completar y reiniciar el temporizador lo puede hacer cualquiera en casa (como marcar una tarea):
# el premio está limitado por el servidor a una vez por comida y nunca resta estrellas.


@app.post("/api/happy-rush/empezar")
def empezar_rush(conn: sqlite3.Connection = Depends(get_conn)):
    with transaccion(conn):
        return _ok(happy_rush=familystars.empezar_rush(conn))


@app.post("/api/happy-rush/completar")
def completar_rush(conn: sqlite3.Connection = Depends(get_conn)):
    with transaccion(conn):
        return _ok(happy_rush=familystars.completar_rush(conn))


@app.post("/api/happy-rush/reiniciar")
def reiniciar_rush(conn: sqlite3.Connection = Depends(get_conn)):
    with transaccion(conn):
        return _ok(happy_rush=familystars.reiniciar_rush(conn))


# --------------------------------------------------------------------------- puente Brain


@app.get("/api/brain/alertas")
def alertas_brain(
    dias: int = Query(30, ge=1, le=365),
    tipo: str = Query("todos"),
    refrescar: bool = Query(False),
):
    """Próximos vencimientos y garantías de Brain. El token nunca se devuelve al navegador."""
    modo = (tipo or "todos").strip().lower()
    if modo not in brain_bridge.TIPOS:
        return JSONResponse({"detail": "tipo debe ser todos, vencimiento o garantia"}, status_code=422)
    return brain_bridge.obtener_alertas(dias=dias, tipo=modo, refrescar=refrescar)


# --------------------------------------------------------------------------- interfaz (SPA)

@app.api_route("/api/{resto:path}", methods=["GET", "POST", "PUT", "DELETE"], include_in_schema=False)
def api_no_encontrada(resto: str):
    return JSONResponse({"detail": "No encontrado"}, status_code=404)


@app.get("/{ruta:path}", include_in_schema=False)
def interfaz(ruta: str):
    base = config.static_dir().resolve()
    if ruta:
        candidato = (base / ruta).resolve()
        if candidato.is_file() and base in candidato.parents:
            cache = "public, max-age=31536000, immutable" if ruta.startswith("assets/") else "no-cache"
            return FileResponse(candidato, headers={"Cache-Control": cache})
    indice = base / "index.html"
    if indice.is_file():
        return FileResponse(indice, headers={"Cache-Control": "no-cache"})
    return JSONResponse({"detail": "Interfaz sin compilar: ejecuta `npm run build`"}, status_code=503)
