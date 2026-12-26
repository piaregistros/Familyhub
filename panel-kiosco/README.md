# Panel de Pasillo — Fase 3 (Raspberry Pi + Uperfect 15,6")

Paquete completo para convertir la Raspberry Pi detrás de la pared del salón en el **Panel de Pasillo** de casa sobre el monitor táctil Uperfect 15,6" (1920×1080):

1. **Extensión Chromium MV3 (`extension/`)**
   - Barra rápida táctil y discreta sobre `https://familia.cainca.ovh/pantalla` (sin *iframes* detrás de Authelia).
   - **Estado y control de Alarmo** (En casa / Noche / Fuera / Desarmar) y **acciones rápidas de Home Assistant** (puerta de calle con pulso seguro `on → off`, garaje con indicador de abierto/cerrado, «Apagar todo»).
   - **Confirmación por pulsación larga (~1,5 s)** con barra visual de progreso para evitar toques accidentales de Álvaro y Laura.
   - **Lanzador de apps** (`⌂`: Family Hub, Home Assistant, Finanzas, Brain) con PIN anti-toques opcional y **vuelta automática a `/pantalla`** tras inactividad.
   - **Página de opciones (`options.html`)** que guarda la URL y el token de Home Assistant únicamente en `chrome.storage.local` (nunca en el código).
2. **Reposo de pantalla en 2 fases (`sleep-daemon/` + extensión)**
   - **Fase 1 (atenuación suave):** tras 10 min sin actividad (configurable), baja brillo vía `ddcutil` si el monitor lo soporta y aplica un velo oscuro en Chromium.
   - **Fase 2 (standby real):** tras 25 min o cuando Home Assistant avise (noche / nadie en casa), apaga la salida HDMI (`wlr-randr`, `wlopm`, `xset` o `vcgencmd`, con respaldo de pantalla negra limpia).
   - **Despertar inmediato** al tocar la pantalla (el primer toque despierta sin pulsar nada debajo) o mediante webhook local desde el PIR del pasillo en Home Assistant.
3. **Provisión desatendida para la Raspberry Pi (`install-rpi.sh` + `systemd/`)**
   - Configura Chromium en modo kiosco con la extensión cargada y caché en RAM (`tmpfs`) para no desgastar la microSD.
   - Modo opcional `--with-voice` para dejar listo `wyoming-satellite` con un **speakerphone USB** en el puerto TCP `10700`.

---

## Instalación rápida en la Raspberry Pi (copiar y pegar desde la tablet)

Ejecuta este bloque en la Raspberry Pi por SSH cuando llegue el monitor (añade `--with-voice` si ya tienes enchufado el speakerphone USB, y `--ha-lan-sleep` si quieres que Home Assistant despierte/duerma la pantalla por red local):

```bash
clear && git clone --branch feat/fase3-panel-pasillo https://github.com/piaregistros/Familyhub.git ~/familyhub && cd ~/familyhub/panel-kiosco && chmod +x install-rpi.sh test-display-bench.sh && sudo ./install-rpi.sh --with-voice --ha-lan-sleep
```

> Cuando la rama se integre en `main`, podrás omitir `--branch feat/fase3-panel-pasillo`.

---

## Paso 0 obligatorio antes de taladrar el soporte VESA

Con el Uperfect enchufado en mesa (alimentación PD propia + HDMI vídeo + USB táctil a la Pi), ejecuta:

```bash
clear && ~/familyhub/panel-kiosco/test-display-bench.sh HDMI-A-1
```

Comprueba que la pantalla se apaga 5 s, vuelve encendida sin parpadeos y el táctil USB sigue listado y respondiendo.

---

## Configuración inicial en la Raspberry Pi

1. **Conectar Home Assistant en la extensión:**
   - Abre `chrome://extensions` en el Chromium de la Pi → **Family Hub — Panel de Pasillo** → **Opciones**.
   - Introduce tu URL de Home Assistant (ej. `http://homeassistant.local:8123`), genera un **Token de acceso de larga duración** en tu perfil de HA y pégalo ahí.
   - Pulsa **Probar conexión con Home Assistant** y luego **Guardar cambios**.
2. **Webhook de reposo/despertar desde Home Assistant (opcional):**
   - El daemon escucha en el puerto `8765` (`POST /wake`, `POST /dim`, `POST /sleep`, `GET /status`, `GET /health`).
   - Si instalaste con `--ha-lan-sleep`, el token Bearer generado está en `/etc/familyhub-kiosco/sleep-daemon.env`.
   - En Home Assistant puedes crear dos `rest_command` (uno para el PIR del pasillo → `/wake` y otro para «nadie en casa / buenas noches» → `/sleep`).
3. **Satélite de voz USB (`wyoming-satellite`):**
   - Si instalaste con `--with-voice`, revisa `arecord -l` y ajusta `VOICE_MIC_DEVICE` / `VOICE_SND_DEVICE` en `/etc/familyhub-kiosco/voice.env` si fuera necesario.
   - En Home Assistant → **Ajustes → Dispositivos y servicios → Añadir integración → Protocolo Wyoming** → IP de la Raspberry Pi y puerto `10700`.

---

## Tests y validación en desarrollo

```bash
npm test                                               # Tests unitarios Vitest (extensión y reposo)
npm run lint && npm run build                          # ESLint + compilación TypeScript/Vite
./backend/venv/bin/pytest                              # Tests Python (backend + daemon de reposo)
bash -n panel-kiosco/install-rpi.sh panel-kiosco/test-display-bench.sh
```
