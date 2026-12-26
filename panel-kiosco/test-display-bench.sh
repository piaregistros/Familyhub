#!/usr/bin/env bash
# Paso 0: Prueba rápida de mesa para Uperfect 15.6" + Raspberry Pi antes de taladrar el VESA.
# Comprueba qué backend apaga/enciende el HDMI y si el táctil USB sigue visible tras despertar.
set -euo pipefail

OUTPUT="${1:-HDMI-A-1}"

echo "=== Prueba de mesa: Panel de Pasillo (Uperfect 15.6\") ==="
echo "Salida objetivo: ${OUTPUT}"
echo ""

echo "[1/4] Dispositivos táctiles USB detectados ANTES del apagado:"
ls -l /dev/input/by-id/* 2>/dev/null || echo "  (sin entradas en /dev/input/by-id)"
echo ""

BACKEND="none"
for candidate in wlr-randr wlopm xset vcgencmd; do
  if command -v "$candidate" >/dev/null 2>&1; then
    BACKEND="$candidate"
    break
  fi
done
echo "[2/4] Backend de pantalla detectado: ${BACKEND}"

if command -v ddcutil >/dev/null 2>&1; then
  echo "      ddcutil disponible (control de brillo por DDC/CI soportado)."
else
  echo "      ddcutil no instalado (Fase 1 usará overlay oscuro en Chromium)."
fi

if [ "$BACKEND" = "none" ]; then
  echo "AVISO: No se encontró wlr-randr, wlopm, xset ni vcgencmd."
  echo "       Instala wlr-randr (Wayland) o x11-xserver-utils (X11) y repite esta prueba."
  exit 1
fi

echo ""
echo "[3/4] Apagando pantalla 5 segundos con ${BACKEND}..."
case "$BACKEND" in
  wlr-randr) wlr-randr --output "$OUTPUT" --off ;;
  wlopm)     wlopm --off "$OUTPUT" ;;
  xset)      xset dpms force off ;;
  vcgencmd)  vcgencmd display_power 0 ;;
esac

sleep 5

echo "      Encendiendo pantalla de nuevo..."
case "$BACKEND" in
  wlr-randr) wlr-randr --output "$OUTPUT" --on ;;
  wlopm)     wlopm --on "$OUTPUT" ;;
  xset)      xset dpms force on ;;
  vcgencmd)  vcgencmd display_power 1 ;;
esac

sleep 2
echo ""
echo "[4/4] Dispositivos táctiles USB detectados DESPUÉS del despertar:"
ls -l /dev/input/by-id/* 2>/dev/null || echo "  (sin entradas en /dev/input/by-id)"
echo ""
echo "Prueba completada. Verifica que la imagen volvió limpia y que el táctil responde."
