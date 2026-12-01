#!/usr/bin/env bash
# Instala (o reinstala sin perder datos) Family Hub dentro del contenedor. Ejecutar como root:
#   bash /opt/familyhub/deploy/instalar.sh
# Idempotente: se puede repetir tantas veces como haga falta (también tras una instalación a medias).
# Nunca borra /var/lib/familyhub ni sobrescribe /etc/familyhub.env.
set -euo pipefail

# Entorno predecible: el locale C.UTF-8 siempre existe en Debian (evita los avisos de perl/apt) y el PATH
# incluye /usr/local/bin aunque quien nos llame (pct exec) traiga uno más corto.
export LC_ALL=C.UTF-8 LANG=C.UTF-8 LANGUAGE=
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export DEBIAN_FRONTEND=noninteractive

APP=/opt/familyhub
DATOS=/var/lib/familyhub
ENVF=/etc/familyhub.env
NODE_MAYOR=22
PASO="inicio"

TERMINADO=0
al_fallar() {
  local rc=$?
  [ "$rc" = 0 ] || [ "$TERMINADO" = 1 ] || {
  echo
  echo "!! La instalación se ha parado en el paso «$PASO» (código $rc). Mira el mensaje de arriba."
  echo "   Cuando esté arreglado, vuelve a lanzarla (no se pierde nada):"
  echo "     pct exec 108 -- bash /opt/familyhub/deploy/instalar.sh"
  if [ -f "$ENVF" ]; then
    echo "   El PIN de adulto inicial se mostrará al terminar bien. Mientras tanto está en $ENVF"
    echo "   (línea FAMILYHUB_PIN_INICIAL). Para poner otro: pct exec 108 -- familyhub-pin"
  fi
  }
}
trap al_fallar EXIT

paso() { PASO="$1"; echo "== $1"; }

[ "$(id -u)" = 0 ] || { echo "Ejecuta este script como root"; exit 1; }
cd "$APP"

LIBRE_MB=$(df -Pm "$APP" | awk 'NR==2 {print $4}')
if [ "${LIBRE_MB:-0}" -lt 1024 ]; then
  echo "!! Solo quedan ${LIBRE_MB} MB libres en el disco del contenedor; hace falta al menos 1 GB."
  echo "   Amplíalo desde el Proxmox (ej.: pct resize 108 rootfs +4G) y vuelve a lanzar."
  false
fi

paso "Idioma del sistema (locales)"
apt-get update -qq
apt-get install -y -qq locales >/dev/null
for l in "en_US.UTF-8 UTF-8" "es_ES.UTF-8 UTF-8"; do
  if grep -qE "^#?[[:space:]]*${l}" /etc/locale.gen; then
    sed -i -E "s/^#?[[:space:]]*(${l})/\1/" /etc/locale.gen
  else
    echo "$l" >> /etc/locale.gen
  fi
done
locale-gen >/dev/null
update-locale LANG=es_ES.UTF-8
echo "   Generados en_US.UTF-8 y es_ES.UTF-8 (por defecto: es_ES.UTF-8)"

paso "Paquetes del sistema"
apt-get install -y -qq python3-venv python3-pip git curl ca-certificates gnupg xz-utils rsync openssh-client >/dev/null

paso "Usuario, carpetas y orden familyhub-pin"
id familyhub >/dev/null 2>&1 || useradd --system --home-dir "$DATOS" --shell /usr/sbin/nologin familyhub
install -d -o familyhub -g familyhub -m 750 "$DATOS" "$DATOS/copias"
install -m 755 deploy/familyhub-pin /usr/local/bin/familyhub-pin

paso "Configuración ($ENVF)"
db_ruta() { local r; r=$(sed -n 's/^FAMILYHUB_DB=//p' "$ENVF" 2>/dev/null | tail -1); echo "${r:-$DATOS/familyhub.db}"; }
nuevo_pin() { python3 -c 'import secrets; print(f"{secrets.randbelow(10**6):06d}")'; }
if [ ! -f "$ENVF" ]; then
  umask 077
  sed -e "s|^FAMILYHUB_SECRET=.*|FAMILYHUB_SECRET=$(python3 -c 'import secrets; print(secrets.token_hex(32))')|" \
      -e "s|^FAMILYHUB_PIN_INICIAL=.*|FAMILYHUB_PIN_INICIAL=$(nuevo_pin)|" \
      deploy/familyhub.env.example > "$ENVF"
  umask 022
  echo "   Creado $ENVF con clave secreta y PIN inicial nuevos"
else
  echo "   $ENVF ya existe: se conserva"
  # Si la base de datos aún no existe (instalación a medias) y no hay PIN inicial, se genera uno.
  if [ ! -f "$(db_ruta)" ] && ! grep -qE '^FAMILYHUB_PIN_INICIAL=[0-9]{4,8}$' "$ENVF"; then
    if grep -q '^FAMILYHUB_PIN_INICIAL=' "$ENVF"; then
      sed -i "s|^FAMILYHUB_PIN_INICIAL=.*|FAMILYHUB_PIN_INICIAL=$(nuevo_pin)|" "$ENVF"
    else
      echo "FAMILYHUB_PIN_INICIAL=$(nuevo_pin)" >> "$ENVF"
    fi
    echo "   Añadido un PIN inicial nuevo"
  fi
fi
chown root:familyhub "$ENVF" && chmod 640 "$ENVF"

paso "Node.js (solo para compilar la interfaz)"
node_valido() {
  command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 &&
    node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)' 2>/dev/null &&
    npm -v >/dev/null 2>&1
}
# Restos de un intento anterior: enlaces rotos en /usr/local/bin
for b in node npm npx corepack; do
  if [ -L "/usr/local/bin/$b" ] && [ ! -e "/usr/local/bin/$b" ]; then rm -f "/usr/local/bin/$b"; fi
done
hash -r
if node_valido; then
  echo "   Ya instalado"
else
  echo "   Instalando Node.js $NODE_MAYOR desde el repositorio oficial de NodeSource…"
  install -d -m 0755 /etc/apt/keyrings
  if curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg \
     && echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAYOR}.x nodistro main" \
          > /etc/apt/sources.list.d/nodesource.list \
     && apt-get update -qq \
     && apt-get install -y -qq nodejs >/dev/null; then
    hash -r
  else
    echo "   (NodeSource no ha funcionado; pruebo con el binario oficial de nodejs.org)"
  fi
  if ! node_valido; then
    case "$(uname -m)" in x86_64) ARQ=x64;; aarch64) ARQ=arm64;; *) echo "!! Arquitectura no soportada: $(uname -m)"; false;; esac
    BASE="https://nodejs.org/dist/latest-v${NODE_MAYOR}.x"
    SUMAS=$(curl -fsSL "$BASE/SHASUMS256.txt")
    FICH=$(printf '%s\n' "$SUMAS" | awk -v a="linux-$ARQ.tar.xz" '$2 ~ a"$" {print $2; exit}')
    [ -n "$FICH" ] || { echo "!! No encuentro el paquete de Node en $BASE"; false; }
    TMPD=$(mktemp -d /var/tmp/node.XXXXXX)
    curl -fsSL -o "$TMPD/$FICH" "$BASE/$FICH"
    printf '%s\n' "$SUMAS" | awk -v f="$FICH" -v d="$TMPD" '$2==f {print $1"  "d"/"f}' | sha256sum -c --quiet
    rm -rf /opt/node
    mkdir -p /opt/node
    tar -xJf "$TMPD/$FICH" -C /opt/node --strip-components=1 --no-same-owner
    rm -rf "$TMPD"
    for b in node npm npx; do ln -sf "/opt/node/bin/$b" "/usr/local/bin/$b"; done
    hash -r
  fi
  if ! node_valido; then
    echo "!! Node.js/npm no han quedado instalados correctamente."
    echo "   PATH=$PATH"
    ls -l /usr/bin/node /usr/bin/npm /usr/local/bin/node /usr/local/bin/npm /opt/node/bin 2>&1 | sed 's/^/   /'
    false
  fi
fi
echo "   Node $(node -v) · npm $(npm -v) · $(command -v node)"

paso "Backend (entorno Python)"
[ -x backend/venv/bin/python ] || python3 -m venv backend/venv
backend/venv/bin/pip install -q --upgrade pip
backend/venv/bin/pip install -q -r backend/requirements.txt
echo "   $(backend/venv/bin/python --version) · dependencias instaladas"

paso "Interfaz (npm ci + build)"
npm ci --no-audit --no-fund --loglevel=error
npm run build --silent
[ -f dist/index.html ] || { echo "!! La compilación no ha generado dist/index.html"; false; }
echo "   Interfaz compilada en $APP/dist"

paso "Tests"
OK_TESTS=1
SALIDA=$(cd backend && venv/bin/python -m pytest 2>&1) || OK_TESTS=0
echo "   backend: $(printf '%s\n' "$SALIDA" | grep -E '[0-9]+ (passed|failed|error)' | tail -1 || true)"
[ "$OK_TESTS" = 1 ] || printf '%s\n' "$SALIDA" | tail -20
SALIDA_NPM=$(NO_COLOR=1 FORCE_COLOR=0 npm test --silent 2>&1) || OK_TESTS=0
echo "   interfaz: $(printf '%s\n' "$SALIDA_NPM" | sed 's/\x1b\[[0-9;]*m//g' | grep -E '^ +Tests' | sed 's/^ *//' || true)"
[ "$OK_TESTS" = 1 ] || printf '%s\n' "$SALIDA_NPM" | tail -20
[ "$OK_TESTS" = 1 ] || { echo "!! Hay tests que fallan: no se arranca el servicio."; false; }

paso "Servicio y copias automáticas"
cp deploy/familyhub.service deploy/familyhub-copia.service deploy/familyhub-copia.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q familyhub familyhub-copia.timer
systemctl restart familyhub
systemctl start familyhub-copia.timer
SALUD=""
for _ in $(seq 1 30); do
  if SALUD=$(curl -fsS http://127.0.0.1:8080/api/salud 2>/dev/null); then break; fi
  sleep 1
done
if [ -z "$SALUD" ]; then
  echo "!! El servicio no responde. Últimas líneas del registro:"
  journalctl -u familyhub -n 30 --no-pager 2>/dev/null | sed 's/^/   /' || true
  false
fi
echo "   Servicio: $(systemctl is-active familyhub) · Salud: $SALUD"
git log -1 --format='   Versión: %h %ad %s' --date=short

paso "PIN de adulto"
PIN_ENV=$(sed -n 's/^FAMILYHUB_PIN_INICIAL=//p' "$ENVF" | tail -1)
# ¿El PIN de la base de datos sigue siendo el inicial? (se comprueba con el hash, como usuario familyhub)
ESTADO_PIN=$(cd backend && runuser -u familyhub -- env FAMILYHUB_DB="$(db_ruta)" PIN="$PIN_ENV" venv/bin/python -c '
import os, sqlite3
from app.auth import verificar_hash
try:
    c = sqlite3.connect("file:%s?mode=ro" % os.environ["FAMILYHUB_DB"], uri=True)
    f = c.execute("SELECT valor FROM meta WHERE clave = %r" % "pin_hash").fetchone()
except sqlite3.Error:
    f = None
pin = os.environ.get("PIN", "")
print("sin_pin" if not f else ("inicial" if pin and verificar_hash(pin, f[0]) else "cambiado"))
' 2>/dev/null || echo "desconocido")
TERMINADO=1
echo
echo "=========================================================="
case "$ESTADO_PIN" in
  inicial)
    echo "  PIN DE ADULTO INICIAL:  $PIN_ENV"
    echo "  Apúntalo y cámbialo en Config → PIN de adulto."
    ;;
  cambiado)
    echo "  El PIN de adulto ya está personalizado (no es el inicial)."
    ;;
  *)
    echo "  No hay PIN de adulto todavía. Créalo con:  pct exec 108 -- familyhub-pin"
    ;;
esac
echo "  ¿Olvidado? Desde el Proxmox:  pct exec 108 -- familyhub-pin"
echo "=========================================================="
