#!/usr/bin/env bash
# Copia de seguridad consistente de Family Hub (SQLite con la API de backup + exportación JSON).
# La lanza el temporizador familyhub-copia.timer cada noche; también se puede ejecutar a mano.
set -euo pipefail
DIR="${FAMILYHUB_COPIAS_DIR:-/var/lib/familyhub/copias}"
DIAS="${FAMILYHUB_COPIAS_DIAS:-30}"
cd /opt/familyhub/backend
venv/bin/python -m app.cli copia "$DIR"
find "$DIR" -maxdepth 1 -type f -name 'familyhub-*' -mtime +"$DIAS" -delete
if [ -n "${FAMILYHUB_COPIA_REMOTA:-}" ]; then
  # Opcional: requiere una clave SSH del usuario familyhub autorizada en el destino (ver docs/DESPLIEGUE.md).
  rsync -a --delete -e "ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new" "$DIR"/ "$FAMILYHUB_COPIA_REMOTA"
fi
