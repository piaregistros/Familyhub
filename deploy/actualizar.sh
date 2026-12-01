#!/usr/bin/env bash
# Actualiza Family Hub a la última versión de GitHub: copia de seguridad → código → dependencias → build → tests →
# reinicio → comprobación de salud. Si los tests fallan, NO reinicia y vuelve a la versión anterior del código.
#   bash /opt/familyhub/deploy/actualizar.sh
set -euo pipefail
export LC_ALL=C.UTF-8 LANG=C.UTF-8 LANGUAGE=
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
APP=/opt/familyhub
RAMA=${RAMA:-main}
cd "$APP"
set -a; . /etc/familyhub.env; set +a

echo "== Copia de seguridad previa"
runuser -u familyhub -- env FAMILYHUB_DB="$FAMILYHUB_DB" FAMILYHUB_COPIAS_DIR="${FAMILYHUB_COPIAS_DIR:-/var/lib/familyhub/copias}" \
  FAMILYHUB_COPIAS_DIAS="${FAMILYHUB_COPIAS_DIAS:-30}" FAMILYHUB_COPIA_REMOTA="" "$APP/deploy/copia.sh" | sed 's/^/   /'

ANTES=$(git rev-parse HEAD)
echo "== Código ($RAMA)"
git fetch -q origin
git merge --ff-only -q "origin/$RAMA"
AHORA=$(git rev-parse HEAD)
[ "$ANTES" = "$AHORA" ] && echo "   Ya estaba en la última versión ($(git log -1 --format=%h))" || git log --oneline "$ANTES..$AHORA" | sed 's/^/   /'

volver() {
  echo "!! $1 · vuelvo a $ANTES sin reiniciar el servicio"
  git reset -q --hard "$ANTES"
  backend/venv/bin/pip install -q -r backend/requirements.txt || true
  npm ci --no-audit --no-fund --loglevel=error >/dev/null 2>&1 && npm run build --silent >/dev/null 2>&1 || true
  exit 1
}

echo "== Dependencias y build"
backend/venv/bin/pip install -q -r backend/requirements.txt || volver "pip install ha fallado"
npm ci --no-audit --no-fund --loglevel=error || volver "npm ci ha fallado"
npm run build --silent || volver "La compilación de la interfaz ha fallado"

echo "== Tests"
SALIDA=$(cd backend && venv/bin/python -m pytest 2>&1) || { echo "$SALIDA" | tail -15; volver "Los tests del backend fallan"; }
echo "   backend: $(echo "$SALIDA" | tail -1)"
SALIDA=$(NO_COLOR=1 FORCE_COLOR=0 npm test --silent 2>&1) || { echo "$SALIDA" | tail -15; volver "Los tests de la interfaz fallan"; }
echo "   interfaz: $(echo "$SALIDA" | sed 's/\x1b\[[0-9;]*m//g' | grep -E '^ +Tests' | sed 's/^ *//' || true)"

echo "== Reinicio"
install -m 755 deploy/familyhub-pin /usr/local/bin/familyhub-pin
cp deploy/familyhub.service deploy/familyhub-copia.service deploy/familyhub-copia.timer /etc/systemd/system/
systemctl daemon-reload
systemctl restart familyhub
ok=""
for _ in $(seq 1 20); do
  if ok=$(curl -fsS http://127.0.0.1:8080/api/salud 2>/dev/null); then break; fi
  sleep 1
done
echo "Servicio: $(systemctl is-active familyhub) · Salud: ${ok:-ERROR}"
git log -1 --format='Versión: %h %ad %s' --date=short
[ -n "$ok" ] || { echo "!! El servicio no responde: journalctl -u familyhub -n 50 --no-pager"; exit 1; }
