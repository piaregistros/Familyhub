#!/usr/bin/env bash
# Se ejecuta en el HOST Proxmox (que tiene Tailscale): copia las copias nocturnas del CT de Family Hub al QNAP.
# Configuración en /etc/familyhub-qnap.conf (no se guarda ninguna contraseña; se usa una clave SSH del host):
#   CT=108
#   QNAP_DESTINO=usuario@100.93.124.62:/share/Backups/familyhub/
# Instalar:  install -m 755 host-copia-qnap.sh /usr/local/sbin/familyhub-copia-qnap
# Cron diario (04:15):  echo '15 4 * * * root /usr/local/sbin/familyhub-copia-qnap' > /etc/cron.d/familyhub-qnap
set -euo pipefail
. /etc/familyhub-qnap.conf
: "${CT:?Falta CT en /etc/familyhub-qnap.conf}" "${QNAP_DESTINO:?Falta QNAP_DESTINO en /etc/familyhub-qnap.conf}"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
pct exec "$CT" -- tar -C /var/lib/familyhub -cf - copias | tar -C "$TMP" -xf -
rsync -a -e "ssh -o BatchMode=yes" "$TMP/copias/" "$QNAP_DESTINO"
echo "$(date '+%F %T') Copias de Family Hub (CT $CT) enviadas a $QNAP_DESTINO"
