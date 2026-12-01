# Cómo contribuir

## Reglas que no se rompen

1. **Puntos = libro de movimientos.** Nunca guardar un saldo ni modificar/borrar movimientos. Cualquier cambio de
   puntos es una fila nueva en `movimiento` (`reglas.anotar`). La base de datos lo impide con triggers y los tests lo
   comprueban.
2. **Las reglas viven en el servidor** (`backend/app/reglas.py`). La interfaz solo pinta y pide; no decide puntos,
   límites, fechas ni permisos.
3. **La fecha "de casa" la decide el servidor** (`reloj.hoy()`, Europe/Madrid). Nada de `new Date()` para decidir qué
   día es en reglas; en la interfaz solo para formatear.
4. **Fechas como `AAAA-MM-DD`** y horas como `HH:MM`. Nada de fechas en texto libre.
5. **Lo que necesita PIN** se protege en el backend con `Depends(requiere_adulto)`; y se añade a la lista de
   `tests/test_api_pin.py::test_config_canjes_y_ajustes_piden_pin`.
6. **Nada se borra del historial**: miembros, tareas y recompensas se desactivan; sus movimientos y canjes se conservan.

## Cambios en la base de datos

- **No modificar** `_m1_inicial` ni migraciones ya publicadas: la base de datos desplegada tiene datos reales.
- Añadir una función nueva al **final** de `MIGRACIONES` en `backend/app/db.py`. Debe ser **idempotente** (usar
  `IF NOT EXISTS`, comprobar columnas con `PRAGMA table_info`) y conservar los datos. Se ejecuta sola al arrancar, en
  una transacción (si falla, no queda nada a medias).
- Si la tabla es nueva, añadirla a `TABLAS` en `backend/app/copias.py` (exportar/importar) en el orden de sus claves
  ajenas.
- Añadir tests: la migración sobre una base con datos y la ida y vuelta exportar → importar.

## Antes de subir nada

```bash
npm run lint && npm run build && npm test
cd backend && venv/bin/python -m pytest
```

Todo en verde. `deploy/actualizar.sh` vuelve a pasar los tests en el servidor y no reinicia si fallan.

## Estilo

- Textos de la interfaz y mensajes de error en español, claros, sin jerga.
- Accesibilidad: cada campo con su `<label>`, botones con texto o `aria-label`, foco visible, confirmación antes de
  borrar o sustituir datos, objetivos táctiles de al menos 40 px.
- Probar en móvil (390 px) y tablet horizontal (1280 px).
