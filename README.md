# Family Hub

Panel familiar en español para la casa: rutinas y tareas con puntos, recompensas, desayunos, menú semanal de comidas y cenas,
lista de la compra, agenda y una vista de pared de solo lectura. Pensado para la tablet o el panel de pared de la cocina y para los móviles de la familia, **todos viendo los
mismos datos** desde un servidor propio en el Proxmox de casa.

- **Producción**: `https://familia.cainca.ovh` (CT 108 en Proxmox, túnel de Cloudflare). Ver [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).
- **Cómo contribuir y reglas de desarrollo**: [CONTRIBUTING.md](CONTRIBUTING.md).

## Qué hace

| Panel | Quién puede |
|---|---|
| Ver todo (familia, puntos, rutinas, agenda, menús, recompensas, historial) | Cualquiera |
| Marcar / desmarcar tareas del día | Cualquiera (niños incluidos) |
| Elegir el desayuno de hoy | Cualquiera, para quien tenga «Elige desayuno» activado |
| Canjear recompensas, ajustar puntos, anular canjes | **PIN de adulto** |
| Planificar el menú (comida y cena, quién come en casa, platos por persona), copiar la semana anterior, platos e ingredientes | **PIN de adulto** |
| Lista de la compra: añadir, marcar como comprado, quitar | Cualquiera |
| Reiniciar rutinas de hoy | **PIN de adulto** |
| Vista de pared `/pantalla` (solo lectura) | Cualquiera, sin PIN |
| Config: familia, tareas, recompensas, opciones, agenda, distribución, copias | **PIN de adulto** |

- **Rutinas**: cada tarea es de un miembro, con franja (mañana/tarde/noche), puntos y si se repite cada día. El panel
  enseña la franja actual (mañana de 05:00 a 09:00; el resto, tarde y noche) o todas.
- **Agenda** con fechas reales y vista semanal navegable (‹ ›). Google Calendar opcional y de solo lectura.
- **Menú semanal** (`/menu`): comida y cena de cada día, navegable por semanas. Reutiliza las antiguas «cenas»:
  las *opciones de cena* son ahora el **catálogo de platos** (con ingredientes) y las cenas ya planificadas siguen ahí.
  En cada comida se puede marcar quién **no come en casa** (turnos, guardias, comedor) y poner un **plato distinto a
  una persona**. Botón **Copiar semana anterior** (rellena huecos o sustituye).
- **Lista de la compra** (`/compra`): sale de los ingredientes de los platos del menú de esa semana, agrupada por
  categorías, más artículos añadidos a mano («Leche, 6 briks»). Se marca lo comprado y se puede quitar lo comprado.
- **Vista de pared** (`/pantalla`): solo lectura, pensada para un Echo Show 15 en horizontal (1920×1080) abierto en el
  navegador Silk. Hoy y mañana en grande, la semana resumida, la compra pendiente y la hora. Se refresca sola cada
  30 s y recarga la página cada 6 h. No pide PIN, igual que el resto de lo que se puede *ver* en el panel.
- **Historial**: libro de puntos con todos los movimientos y los canjes.
- **Sincronización**: cada dispositivo consulta cada 15 s si ha habido cambios (y al volver a la pestaña) y se refresca solo.

## Reglas de la casa (las aplica el servidor)

1. **Los puntos son un libro de movimientos.** Completar una tarea, desmarcarla, canjear, anular un canje o ajustar
   a mano añade un movimiento. El saldo **nunca se guarda**: es la suma de los movimientos. Los movimientos no se
   modifican ni se borran (lo impide la propia base de datos); una corrección es otro movimiento con su motivo.
2. **Desmarcar devuelve exactamente lo ganado** con esa tarea (aunque luego se cambiara su valor), y solo el mismo
   día. Para corregir días anteriores, un ajuste.
3. **El día lo marca la hora de Madrid en el servidor.** Las tareas «cada día» se reinician solas a medianoche
   (Europe/Madrid, con cambio de hora incluido), da igual la hora del dispositivo. «Reiniciar hoy» las vuelve a dejar
   pendientes conservando los puntos.
4. **Las recompensas se pueden canjear muchas veces.** Opcionalmente con límite por persona: N veces al día, a la
   semana (lunes a domingo) o al mes. Anular un canje devuelve los puntos y libera el límite.
5. **Nada desaparece del historial.** Retirar a un miembro lo archiva: sus tareas pasan a otra persona (o se
   desactivan), sus eventos pasan a otra persona (o a «Familia») y su historial se conserva. Borrar tareas o
   recompensas las desactiva.
6. **El PIN de adulto** se guarda solo como hash (PBKDF2-SHA256). Abre una sesión de 15 min en ese dispositivo.
   Tras 5 fallos desde un dispositivo se bloquea 5 min, y tras 20 fallos en total, 15 min. Cambiar el PIN cierra
   todas las sesiones de adulto.

## Datos iniciales

Una base de datos nueva nace con la semilla de `FAMILYHUB_SEMILLA`:
- `real` (por defecto): Pablo (adulto), Laura y Álvaro (con rutinas y desayuno), desayunos de casa (tostada de pavo y
  queso, de mantequilla de cacahuete y miel, de mantequilla de cacahuete y mermelada, cereales y batido), cenas,
  recompensas y rutinas tipo. **Sin puntos ni historial**.
- `demo`: familia de ejemplo con puntos, para enseñar la app.
- `vacio`: nada; todo desde Config.

**Datos de la versión anterior**: si un navegador tiene datos guardados de la versión antigua (`familyHub_*` en
`localStorage`), la app lo detecta y ofrece importarlos al servidor una sola vez (pide PIN). Los puntos llegan como
«saldo inicial», los eventos con «Hoy» pasan a la fecha de hoy y la cena de cada día de la semana a su fecha. Los datos
antiguos no se borran del navegador.

## Arquitectura

```
navegador (React + TS + Vite)  ──HTTP──▶  FastAPI (uvicorn :8080)  ──▶  SQLite (/var/lib/familyhub)
                                           └─ sirve también la interfaz compilada (dist/)
```

- `src/`: interfaz. `App.tsx` (carga, sincronización, PIN), `components/Resumen.tsx` (panel), `components/Agenda.tsx`,
  `components/Historial.tsx`, `components/PinDialog.tsx`, `components/MenuSemanal.tsx`, `components/ListaCompra.tsx`,
  `components/Pantalla.tsx`, `ControlCenter.tsx` (Config), `api.ts` (cliente),
  `lib/` (fechas, recompensas y datos antiguos, con tests), `services/googleCalendar.ts`.
- `backend/app/`: `main.py` (API REST), `reglas.py` (reglas de la casa), `db.py` (esquema versionado y migraciones),
  `menu.py` (menú, platos, compra), `auth.py` (PIN), `copias.py` (exportar/importar y conversión de datos antiguos), `estado.py`, `semilla.py`, `cli.py`.
- `deploy/`: unidad systemd, temporizador de copias, `instalar.sh`, `actualizar.sh`, `copia.sh`, `familyhub-pin`,
  `host-copia-qnap.sh` y `familyhub.env.example`.

API principal (todo en `/api`, documentación interactiva en `/api/docs`): `GET estado?semana=AAAA-MM-DD`,
`GET revision`, `POST tareas/{id}/marcar`, `PUT desayunos`, `POST adulto` (PIN), y el resto de altas, ediciones y
bajas de miembros, tareas, recompensas, canjes, movimientos, opciones, cenas, eventos, disposición, `exportar` e
`importar`. Planificador: `GET menu?semana=`, `PUT menu`, `PUT menu/presencia`, `POST menu/copiar-semana-anterior`,
`GET/POST platos`, `PUT/DELETE platos/{id}`, `GET compra?semana=`, `POST compra`, `PUT compra/marcar`,
`POST compra/quitar`, `POST compra/limpiar`, `GET pantalla`.

## Desarrollo en local

Requisitos: Node.js ≥ 20.19 y Python ≥ 3.11.

```sh
npm install
python3 -m venv backend/venv && backend/venv/bin/pip install -r backend/requirements.txt

# Terminal 1: backend (base de datos en backend/data/, PIN 1234)
cd backend && FAMILYHUB_PIN_INICIAL=1234 venv/bin/uvicorn app.main:app --reload --port 8080

# Terminal 2: interfaz con recarga en caliente (http://localhost:5173, /api va al backend)
npm run dev
```

Comprobaciones (todas deben pasar antes de subir nada):

```sh
npm run lint && npm run build && npm test           # interfaz: ESLint, TypeScript + build, Vitest
cd backend && venv/bin/python -m pytest             # backend: reglas, PIN, migraciones, copias
```

Para probar todo junto como en producción: `npm run build` y abrir `http://localhost:8080` (el backend sirve `dist/`).

## Configuración

Variables de entorno (en producción, `/etc/familyhub.env`; plantilla en `deploy/familyhub.env.example`):
`FAMILYHUB_DB`, `FAMILYHUB_STATIC`, `FAMILYHUB_SECRET`, `FAMILYHUB_COOKIE_SECURE`, `FAMILYHUB_PIN_INICIAL`,
`FAMILYHUB_SEMILLA`, `FAMILYHUB_TZ`, `FAMILYHUB_SESION_MINUTOS`, `FAMILYHUB_GOOGLE_CLIENT_ID`, `FAMILYHUB_COPIAS_*`.

### Google Calendar (opcional, solo lectura)

1. En [Google Cloud Console](https://console.cloud.google.com/): habilitar **Google Calendar API**, configurar la
   pantalla de consentimiento y crear un **OAuth Client ID** de tipo *Web application*.
2. Orígenes JavaScript autorizados: `https://familia.cainca.ovh` (y `http://localhost:5173` para desarrollo).
3. Poner el Client ID en `FAMILYHUB_GOOGLE_CLIENT_ID` y reiniciar el servicio. Se lee en tiempo de ejecución: no hay
   que recompilar.

El Client ID es público; **nunca** se pone un *client secret*. Mientras la pantalla de consentimiento esté en modo de
pruebas, las cuentas que autoricen deben estar como usuarios de prueba. El token vive solo en memoria del navegador;
los eventos de Google se muestran pero no se copian a Family Hub.

**Alternativa sin OAuth en cada dispositivo**: Home Assistant de Casa Aljucer (`https://aljucer.cainca.ovh`) ya tiene la
integración de Google Calendar. Una versión futura podría leer los eventos desde el servidor con la API de HA
(`GET /api/calendars/calendar.xxx?start=…&end=…` con un token de larga duración guardado en `/etc/familyhub.env`), y así
todos los dispositivos verían Google sin conectar nada. No está implementado todavía.

### Cloudflare Access (opcional)

El PIN protege los cambios, pero cualquiera con la URL puede ver el panel. Para limitar quién lo ve, poner
`familia.cainca.ovh` detrás de Cloudflare Access (ver docs/DESPLIEGUE.md).

## Puente con Brain

Family Hub puede mostrar la tarjeta **Próximos vencimientos y garantías** consultando
`GET /api/v1/bridge/familyhub/alertas` de Brain a través del backend.

Configura en `/etc/familyhub.env` (el servicio lee `EnvironmentFile`):

- `BRAIN_API_URL`: URL base de Brain, por ejemplo `http://192.168.1.110:8095`.
- `BRAIN_API_TOKEN`: token de ámbito `familia`. Solo lo usa el servidor; no se envía al navegador.
- `BRAIN_API_TIMEOUT`: segundos de espera (por defecto `4`).

Si faltan la URL o el token, `GET /api/brain/alertas` responde `configured: false` y la tarjeta no aparece.

