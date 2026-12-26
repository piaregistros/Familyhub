#!/usr/bin/env bash
# Provisión desatendida del Panel de Pasillo (Family Hub Fase 3) para Raspberry Pi OS.
# Instala Chromium en modo kiosco con la extensión MV3, el daemon de reposo en 2 fases
# y opcionalmente (--with-voice) wyoming-satellite listo para un speakerphone USB.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="/opt/familyhub-kiosco"
CONFIG_DIR="/etc/familyhub-kiosco"
KIOSK_USER="${SUDO_USER:-${USER}}"
KIOSK_URL="https://familia.cainca.ovh/pantalla"
WITH_VOICE=0
HA_LAN_SLEEP=0
DRY_RUN=0

usage() {
  cat <<'EOF'
Uso: sudo ./install-rpi.sh [opciones]

Opciones:
  --user <usuario>   Usuario de sesión gráfica en la Pi (por defecto: usuario actual)
  --url <url>        URL principal del kiosco (por defecto: https://familia.cainca.ovh/pantalla)
  --with-voice       Instala y configura wyoming-satellite para speakerphone USB
  --ha-lan-sleep     Expone el daemon de reposo en 0.0.0.0:8765 con token Bearer aleatorio para HA
  --dry-run          Muestra los pasos que se ejecutarían sin modificar el sistema
  -h, --help         Muestra esta ayuda
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --user) KIOSK_USER="$2"; shift 2 ;;
    --url) KIOSK_URL="$2"; shift 2 ;;
    --with-voice) WITH_VOICE=1; shift ;;
    --ha-lan-sleep) HA_LAN_SLEEP=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Opción desconocida: $1" >&2; usage; exit 1 ;;
  esac
done

run() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

if [[ "$DRY_RUN" -eq 0 && "$EUID" -ne 0 ]]; then
  echo "Ejecuta este script con sudo: sudo $0 $*" >&2
  exit 1
fi

if ! id "$KIOSK_USER" >/dev/null 2>&1; then
  echo "El usuario '$KIOSK_USER' no existe en este equipo." >&2
  exit 1
fi
KIOSK_UID="$(id -u "$KIOSK_USER")"

echo "=== Instalación del Panel de Pasillo (Family Hub Fase 3) ==="
echo "Usuario kiosco : ${KIOSK_USER} (uid=${KIOSK_UID})"
echo "URL principal  : ${KIOSK_URL}"
if [[ "$WITH_VOICE" -eq 1 ]]; then
  echo "Voz USB        : SÍ (wyoming-satellite)"
else
  echo "Voz USB        : NO"
fi
if [[ "$HA_LAN_SLEEP" -eq 1 ]]; then
  echo "Sleep API LAN  : SÍ (0.0.0.0:8765 con token)"
else
  echo "Sleep API LAN  : Solo local (127.0.0.1:8765)"
fi
echo ""

echo "[1/6] Instalando paquetes base del kiosco y control de pantalla..."
run apt-get update -qq
run apt-get install -y --no-install-recommends \
  chromium wlr-randr ddcutil unclutter python3 python3-venv alsa-utils curl ca-certificates || \
run apt-get install -y --no-install-recommends \
  chromium-browser wlr-randr ddcutil unclutter python3 python3-venv alsa-utils curl ca-certificates

CHROMIUM_BIN="chromium"
if command -v chromium-browser >/dev/null 2>&1; then
  CHROMIUM_BIN="chromium-browser"
elif command -v chromium >/dev/null 2>&1; then
  CHROMIUM_BIN="chromium"
fi

echo "[2/6] Copiando extensión MV3 y daemon de reposo a ${INSTALL_DIR}..."
run mkdir -p "${INSTALL_DIR}/extension" "${INSTALL_DIR}/sleep-daemon" "${CONFIG_DIR}"
run cp -a "${SCRIPT_DIR}/extension/." "${INSTALL_DIR}/extension/"
run cp -a "${SCRIPT_DIR}/sleep-daemon/sleep_daemon.py" "${INSTALL_DIR}/sleep-daemon/sleep_daemon.py"
run chmod +x "${INSTALL_DIR}/sleep-daemon/sleep_daemon.py"
run chown -R "${KIOSK_USER}:${KIOSK_USER}" "${INSTALL_DIR}"

echo "[3/6] Preparando configuración del daemon de reposo (${CONFIG_DIR}/sleep-daemon.env)..."
SLEEP_ENV="${CONFIG_DIR}/sleep-daemon.env"
if [[ ! -f "$SLEEP_ENV" ]]; then
  SLEEP_HOST="127.0.0.1"
  SLEEP_TOKEN=""
  if [[ "$HA_LAN_SLEEP" -eq 1 ]]; then
    SLEEP_HOST="0.0.0.0"
    SLEEP_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
  fi
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] Crear ${SLEEP_ENV} (HOST=${SLEEP_HOST})"
  else
    cat > "$SLEEP_ENV" <<EOF
SLEEP_DAEMON_HOST=${SLEEP_HOST}
SLEEP_DAEMON_PORT=8765
SLEEP_DAEMON_TOKEN=${SLEEP_TOKEN}
SLEEP_DIM_AFTER_SEC=600
SLEEP_STANDBY_AFTER_SEC=1500
SLEEP_DISPLAY_BACKEND=auto
SLEEP_DISPLAY_OUTPUT=HDMI-A-1
SLEEP_DAEMON_TOUCH_DEVICE=
EOF
    chmod 600 "$SLEEP_ENV"
    chown "${KIOSK_USER}:${KIOSK_USER}" "$SLEEP_ENV"
  fi
else
  echo "      Manteniendo ${SLEEP_ENV} existente."
fi

echo "[4/6] Protegiendo la microSD (caché temporal en RAM / tmpfs)..."
if ! grep -q '/tmp/familyhub-chromium-cache' /etc/fstab 2>/dev/null; then
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] Añadir tmpfs /tmp/familyhub-chromium-cache a /etc/fstab"
  else
    mkdir -p /tmp/familyhub-chromium-cache
    echo "tmpfs /tmp/familyhub-chromium-cache tmpfs defaults,noatime,nosuid,size=128m,uid=${KIOSK_UID},gid=${KIOSK_UID} 0 0" >> /etc/fstab
    mount /tmp/familyhub-chromium-cache || true
  fi
fi

echo "[5/6] Instalando unidades systemd (kiosco + reposo)..."
render_unit() {
  local src="$1"
  local dst="$2"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] Instalar unidad ${dst} desde ${src}"
    return
  fi
  sed \
    -e "s|__KIOSK_USER__|${KIOSK_USER}|g" \
    -e "s|__KIOSK_UID__|${KIOSK_UID}|g" \
    -e "s|__CHROMIUM_BIN__|${CHROMIUM_BIN}|g" \
    -e "s|__KIOSK_URL__|${KIOSK_URL}|g" \
    "$src" > "$dst"
}

render_unit "${SCRIPT_DIR}/systemd/familyhub-sleep.service" "/etc/systemd/system/familyhub-sleep.service"
render_unit "${SCRIPT_DIR}/systemd/familyhub-kiosk.service" "/etc/systemd/system/familyhub-kiosk.service"
run systemctl daemon-reload
run systemctl enable --now familyhub-sleep.service
run systemctl enable familyhub-kiosk.service

if [[ "$WITH_VOICE" -eq 1 ]]; then
  echo "[6/6] Instalando satélite de voz USB (wyoming-satellite)..."
  run apt-get install -y --no-install-recommends git python3-pip libopenblas-dev
  if [[ ! -d /opt/wyoming-satellite ]]; then
    run git clone --depth 1 https://github.com/rhasspy/wyoming-satellite.git /opt/wyoming-satellite
  fi
  run python3 -m venv /opt/wyoming-satellite/.venv
  run /opt/wyoming-satellite/.venv/bin/pip install --upgrade pip
  run /opt/wyoming-satellite/.venv/bin/pip install -e "/opt/wyoming-satellite[silerovad,webrtc]"
  run chown -R "${KIOSK_USER}:${KIOSK_USER}" /opt/wyoming-satellite

  # Autodetección orientativa del speakerphone USB (ALSA)
  USB_CARD="$(arecord -l 2>/dev/null | awk -F'[: \\[]+' '/USB|Jabra|Speaker|Audio/ {print $3; exit}' || true)"
  VOICE_DEV="plughw:CARD=${USB_CARD:-Device},DEV=0"
  VOICE_ENV="${CONFIG_DIR}/voice.env"
  if [[ ! -f "$VOICE_ENV" ]]; then
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[dry-run] Crear ${VOICE_ENV} con dispositivo ${VOICE_DEV}"
    else
      cat > "$VOICE_ENV" <<EOF
VOICE_SATELLITE_NAME=Panel Pasillo
VOICE_PORT=10700
VOICE_MIC_DEVICE=${VOICE_DEV}
VOICE_SND_DEVICE=${VOICE_DEV}
EOF
      chmod 644 "$VOICE_ENV"
    fi
  fi

  render_unit "${SCRIPT_DIR}/systemd/wyoming-satellite.service" "/etc/systemd/system/wyoming-satellite.service"
  run systemctl daemon-reload
  run systemctl enable --now wyoming-satellite.service
else
  echo "[6/6] Satélite de voz omitido (usa --with-voice cuando conectes el speakerphone USB)."
fi

echo ""
echo "=== Instalación finalizada ==="
echo "Siguientes pasos:"
echo "  1) Ejecuta la prueba de mesa antes de taladrar: ${SCRIPT_DIR}/test-display-bench.sh"
echo "  2) Arranca o reinicia el kiosco: sudo systemctl restart familyhub-kiosk.service"
echo "  3) Abre las opciones de la extensión (chrome://extensions → Panel de Pasillo → Opciones)"
echo "     y guarda tu URL + token de Home Assistant en chrome.storage.local."
if [[ "$HA_LAN_SLEEP" -eq 1 ]]; then
  echo "  4) El token local del daemon de reposo se guardó en ${SLEEP_ENV} (permisos 600)."
fi
