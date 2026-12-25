"""Calendario escolar de la Región de Murcia: festivos y vacaciones, para el modo de día «auto».

Festivos: nacionales + regionales de Murcia (San José, 19 de marzo; Día de la Región, 9 de junio),
con Jueves y Viernes Santo calculados a partir de la Pascua (algoritmo gregoriano), válido para cualquier año.
"""
from __future__ import annotations

from datetime import date, timedelta

# (mes, día) de los festivos fijos.
FESTIVOS_FIJOS = (
    (1, 1),    # Año Nuevo
    (1, 6),    # Reyes
    (3, 19),   # San José (Murcia)
    (5, 1),    # Día del Trabajo
    (6, 9),    # Día de la Región de Murcia
    (8, 15),   # Asunción
    (10, 12),  # Fiesta Nacional
    (11, 1),   # Todos los Santos
    (12, 6),   # Constitución
    (12, 8),   # Inmaculada
    (12, 25),  # Navidad
)


def domingo_pascua(anio: int) -> date:
    """Domingo de Pascua (calendario gregoriano), algoritmo anónimo / Meeus."""
    a = anio % 19
    b, c = divmod(anio, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    mes = (h + l - 7 * m + 114) // 31
    dia = ((h + l - 7 * m + 114) % 31) + 1
    return date(anio, mes, dia)


def festivos(anio: int) -> set[date]:
    dias = {date(anio, mes, dia) for mes, dia in FESTIVOS_FIJOS}
    pascua = domingo_pascua(anio)
    dias.add(pascua - timedelta(days=3))  # Jueves Santo
    dias.add(pascua - timedelta(days=2))  # Viernes Santo
    return dias


def es_festivo(dia: date) -> bool:
    return dia in festivos(dia.year)


def vacaciones_escolares(anio: int) -> list[tuple[date, date]]:
    """Periodos de vacaciones escolares (inicio, fin, ambos incluidos) que caen dentro del año o lo cruzan."""
    pascua = domingo_pascua(anio)
    return [
        (date(anio - 1, 12, 23), date(anio, 1, 7)),        # Navidad (la que empezó el año anterior)
        (date(anio, 12, 23), date(anio + 1, 1, 7)),        # Navidad (la que empieza este año)
        (pascua - timedelta(days=8), pascua + timedelta(days=1)),  # Sábado de Pasión → Lunes de Pascua
        (date(anio, 6, 24), date(anio, 9, 7)),             # Verano
    ]


def es_vacaciones_escolares(dia: date) -> bool:
    return any(inicio <= dia <= fin for inicio, fin in vacaciones_escolares(dia.year))


def tipo_dia_auto(dia: date) -> str:
    """festivo > finde > vacaciones (laborables) > cole."""
    if es_festivo(dia):
        return "festivo"
    if dia.weekday() >= 5:
        return "finde"
    if es_vacaciones_escolares(dia):
        return "vacaciones"
    return "cole"
