#!/usr/bin/env bash
# Instala (o reinstala sin perder datos) Family Hub dentro del contenedor. Ejecutar como root desde /opt/familyhub:
#   bash /opt/familyhub/deploy/instalar.sh
# Idempotente: se puede repetir. Nunca borra /var/lib/familyhub ni sobrescribe /etc/familyhub.env.
set -euo pipefail
APP=/opt/familyhub
DATOS=/var/lib/familyhub
ENVF=/etc/familyhub.env
NODE_MAYOR=22
cd "$APP"

echo "== Paquetes del sistema"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq python3-venv python3-pip git curl ca-certificates xz-utils rsync openssh-client >/dev/null

echo "== Node.js (solo para compilar la interfaz)"
necesita_node=1
if command -v node >/dev/null; then
  v=$(node -p 'process.versions.node')
  if node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)'; then
    necesita_node=0; echo "   Node $v ya instalado"
  fi
fi
if [ "$necesita_node" = 1 ]; then
  case "$(uname -m)" in x86_64) ARQ=x64;; aarch64) ARQ=arm64;; *) echo "Arquitectura no soportada: $(uname -m)"; exit 1;; esac
  BASE="https://nodejs.org/dist/latest-v${NODE_MAYOR}.x"
  FICH=$(curl -fsSL "$BASE/SHASUMS256.txt" | awk -v a="linux-$ARQ.tar.xz" '$2 ~ a"$" {print $2}' | head -1)
  SUMA=$(curl -fsSL "$BASE/SHASUMS256.txt" | awk -v f="$FICH" '$2==f {print $1}')
  curl -fsSL -o "/tmp/$FICH" "$BASE/$FICH"
  echo "$SUMA  /tmp/$FICH" | sha256sum -c --quiet
  rm -rf /opt/node && mkdir -p /opt/node
  tar -xJf "/tmp/$FICH" -C /opt/node --strip-components=1 && rm -f "/tmp/$FICH"
  ln -sf /opt/node/bin/node /usr/local/bin/node
  ln -sf /opt/node/bin/npm /usr/local/bin/npm
  ln -sf /opt/node/bin/npx /usr/local/bin/npx
  echo "   Instalado Node $(node -v)"
fi

echo "== Usuario y carpetas"
id familyhub >/dev/null 2>&1 || useradd --system --home-dir "$DATOS" --shell /usr/sbin/nologin familyhub
install -d -o familyhub -g familyhub -m 750 "$DATOS" "$DATOS/copias"

echo "== Configuración ($ENVF)"
PIN_NUEVO=""
if [ ! -f "$ENVF" ]; then
  umask 077
  PIN_NUEVO=$(python3 -c 'import secrets; print(f"{secrets.randbelow(10**6):06d}")')
  sed -e "s|^FAMILYHUB_SECRET=.*|FAMILYHUB_SECRET=$(python3 -c 'import secrets; print(secrets.token_hex(32))')|" \
      -e "s|^FAMILYHUB_PIN_INICIAL=.*|FAMILYHUB_PIN_INICIAL=$PIN_NUEVO|" \
      deploy/familyhub.env.example > "$ENVF"
  chown root:familyhub "$ENVF" && chmod 640 "$ENVF"
  umask 022
  echo "   Creado $ENVF con clave secreta y PIN inicial nuevos"
fi

echo "== Backend (entorno Python)"
[ -x backend/venv/bin/python ] || python3 -m venv backend/venv
backend/venv/bin/pip install -q --upgrade pip
backend/venv/bin/pip install -q -r backend/requirements.txt

echo "== Interfaz (npm ci + build)"
npm ci --no-audit --no-fund --loglevel=error
npm run build --silent

echo "== Tests"
OK_TESTS=1
SALIDA=$(cd backend && venv/bin/python -m pytest -q 2>&1) || OK_TESTS=0
echo "   backend: $(echo "$SALIDA" | tail -1)"
SALIDA=$(npm test --silent 2>&1) || OK_TESTS=0
echo "   interfaz: $(echo "$SALIDA" | grep -E '^ +Tests' | sed 's/^ *//')"
[ "$OK_TESTS" = 1 ] || { echo "!! Hay tests que fallan: no se arranca. Revisa: cd $APP/backend && venv/bin/python -m pytest ; cd $APP && npm test"; exit 1; }

echo "== Servicio y copias automáticas"
install -m 755 deploy/familyhub-pin /usr/local/bin/familyhub-pin
cp deploy/familyhub.service deploy/familyhub-copia.service deploy/familyhub-copia.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q familyhub familyhub-copia.timer
systemctl restart familyhub
systemctl start familyhub-copia.timer

ok=""
for i in $(seq 1 20); do
  if ok=$(curl -fsS http://127.0.0.1:8080/api/salud 2>/dev/null); then break; fi
  sleep 1
done
echo "Servicio: $(systemctl is-active familyhub) · Salud: ${ok:-ERROR}"
git log -1 --format='Versión: %h %ad %s' --date=short
if [ -n "$PIN_NUEVO" ]; then
  echo
  echo "=========================================================="
  echo "  PIN DE ADULTO INICIAL:  $PIN_NUEVO"
  echo "  Apúntalo y cámbialo en Config → PIN de adulto."
  echo "  ¿Olvidado? Desde el Proxmox: pct exec <CT> -- familyhub-pin"
  echo "=========================================================="
fi
[ -n "$ok" ]
