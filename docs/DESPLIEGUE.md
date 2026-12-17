# Despliegue de Family Hub en Proxmox (familia.cainca.ovh)

Repositorio (privado): https://github.com/piaregistros/Familyhub (rama `main`)

| Qué | Valor |
|---|---|
| Contenedor | LXC **CT 108** `familyhub`, Debian 12 sin privilegios, 1 núcleo, 1 GB RAM, 6 GB disco, IP por DHCP (configurable) |
| Servicio | `familyhub` (systemd) · **puerto 8080** · API + interfaz en el mismo puerto |
| Código | `/opt/familyhub` (clon del repo con clave de despliegue de solo lectura) |
| Datos | `/var/lib/familyhub/familyhub.db` (SQLite) · copias en `/var/lib/familyhub/copias` |
| Configuración | `/etc/familyhub.env` (se crea sola la primera vez; ver `deploy/familyhub.env.example`) |
| Publicación | `https://familia.cainca.ovh` por el túnel de Cloudflare del CT 101 (Nginx-Proxy, 192.168.1.40) |

Todos los bloques se pegan en la shell de root del Proxmox (`root@proxmox:~#`). No borran nada y se pueden volver a
pegar.

---

## Bloque 1 · Diagnóstico (solo lectura)

Comprueba que el CT 108 está libre y cómo está publicado `protesis.cainca.ovh` en el túnel (para copiar lo mismo).

```bash
bash <<'DIAG'
echo "===== CONTENEDORES"; pct list
echo "===== ¿CT 108 libre?"; pct status 108 2>/dev/null && echo "OJO: el 108 ya existe" || echo "Sí, libre"
echo "===== CT 107 (referencia)"; pct config 107 | grep -E '^(cores|memory|rootfs|net0|unprivileged|features)'
echo "===== Túnel en el CT 101"
pct exec 101 -- sh -c '
systemctl cat cloudflared 2>/dev/null | grep ExecStart | sed -E "s/eyJ[A-Za-z0-9._=-]+/<TOKEN-OCULTO>/g"
for f in /etc/cloudflared/config.yml /etc/cloudflared/config.yaml /root/.cloudflared/config.yml; do
  [ -f "$f" ] && { echo "CONFIG $f:"; grep -viE "credentials|token|secret" "$f"; }
done
command -v docker >/dev/null && docker ps --format "DOCKER: {{.Names}} | {{.Image}}" || true'
echo "===== DNS"; getent hosts familia.cainca.ovh || echo "familia.cainca.ovh todavía no resuelve (normal)"
DIAG
```

---

## Bloque 2 · Crear el CT 108 e instalar la app

Qué hace:
1. Crea el **CT 108** `familyhub` (si ya existe con ese nombre, lo reutiliza) con el mismo almacenamiento y puente que
   el CT 107. IP por DHCP; para IP fija cambia `IP=` (p. ej. `IP="192.168.1.25/24,gw=192.168.1.1"`).
2. Genera una **clave de despliegue de solo lectura** para GitHub. **La primera vez se para** y te enseña la clave:
   añádela en GitHub y vuelve a pegar el bloque entero.
3. La segunda vez clona el repo en `/opt/familyhub` y ejecuta `deploy/instalar.sh`: Node.js (solo para compilar),
   entorno Python, compilación de la interfaz, tests, servicio `familyhub` y copia nocturna.
4. **Al final enseña el PIN de adulto inicial** (6 cifras aleatorias). Apúntalo y cámbialo en Config.

```bash
bash <<'DEPLOY'
set -euo pipefail
CTID=108
NOMBRE=familyhub
IP=dhcp                                  # o "192.168.1.25/24,gw=192.168.1.1"
CT_REF=107                               # de aquí se copian almacenamiento y puente
REPO="git@github-familyhub:piaregistros/Familyhub.git"

# --- 1. Contenedor ---
if pct status "$CTID" >/dev/null 2>&1; then
  ACTUAL=$(pct config "$CTID" | awk '/^hostname:/{print $2}')
  [ "$ACTUAL" = "$NOMBRE" ] || { echo "El CT $CTID ya existe y se llama '$ACTUAL'. Cambia CTID arriba."; exit 1; }
  echo "Reutilizo el CT $CTID ($NOMBRE)"
else
  ALMACEN=$(pct config $CT_REF 2>/dev/null | awk -F'[ :,]+' '/^rootfs:/{print $2}')
  [ -n "$ALMACEN" ] || ALMACEN=$(pvesm status --content rootdir | awk 'NR>1 && $3=="active"{print $1; exit}')
  PUENTE=$(pct config $CT_REF 2>/dev/null | grep -o 'bridge=[^,]*' | head -1 | cut -d= -f2); PUENTE=${PUENTE:-vmbr0}
  ALM_TPL=$(pvesm status --content vztmpl | awk 'NR>1 && $3=="active"{print $1; exit}')
  TPL=$(pveam list "$ALM_TPL" | awk '/debian-12-standard/{print $1}' | sort -V | tail -1)
  if [ -z "$TPL" ]; then
    echo "Descargando plantilla Debian 12…"; pveam update >/dev/null
    T=$(pveam available --section system | awk '/debian-12-standard/{print $2}' | sort -V | tail -1)
    pveam download "$ALM_TPL" "$T"; TPL="$ALM_TPL:vztmpl/$T"
  fi
  echo "Creando CT $CTID ($NOMBRE) en $ALMACEN, puente $PUENTE, plantilla $TPL"
  pct create "$CTID" "$TPL" --hostname "$NOMBRE" --unprivileged 1 --features nesting=1 \
    --cores 1 --memory 1024 --swap 512 --rootfs "$ALMACEN:6" \
    --net0 name=eth0,bridge="$PUENTE",ip="$IP" --onboot 1 --timezone Europe/Madrid \
    --tags familyhub --description "Family Hub · panel familiar · https://familia.cainca.ovh"
fi
pct status "$CTID" | grep -q running || pct start "$CTID"
IPCT=""
for i in $(seq 1 30); do
  IPCT=$(pct exec "$CTID" -- sh -c "ip -4 -o addr show eth0 | awk '{print \$4}' | cut -d/ -f1" 2>/dev/null || true)
  [ -n "$IPCT" ] && break; sleep 2
done
echo "CT $CTID con IP: ${IPCT:-<sin IP todavía>}"

# --- 2. Git y clave de despliegue ---
pct exec "$CTID" -- bash -s <<'EOF'
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive LC_ALL=C.UTF-8 LANG=C.UTF-8
apt-get update -qq
apt-get install -y -qq git openssh-client curl ca-certificates >/dev/null
install -d -m 700 /root/.ssh
[ -f /root/.ssh/familyhub_deploy ] || ssh-keygen -q -t ed25519 -N "" -C "deploy-familyhub-ct" -f /root/.ssh/familyhub_deploy
if ! grep -q "Host github-familyhub" /root/.ssh/config 2>/dev/null; then
  cat >> /root/.ssh/config <<'C'
Host github-familyhub
  HostName ssh.github.com
  Port 443
  User git
  IdentityFile /root/.ssh/familyhub_deploy
  IdentitiesOnly yes
C
fi
chmod 600 /root/.ssh/config
touch /root/.ssh/known_hosts
grep -q "ssh.github.com" /root/.ssh/known_hosts || ssh-keyscan -p 443 ssh.github.com 2>/dev/null >> /root/.ssh/known_hosts
EOF

# --- 3. ¿GitHub acepta la clave? Si no, la enseña y se para ---
if ! pct exec "$CTID" -- git ls-remote "$REPO" >/dev/null 2>&1; then
  echo
  echo "=================  FALTA UN PASO EN GITHUB  ================="
  echo "1) Abre: https://github.com/piaregistros/Familyhub/settings/keys/new"
  echo "2) Title: CT$CTID-familyhub   ·   Key: copia la línea de abajo   ·   NO marques 'Allow write access'"
  echo
  pct exec "$CTID" -- cat /root/.ssh/familyhub_deploy.pub
  echo
  echo "3) Pulsa 'Add key' y vuelve a pegar ESTE MISMO BLOQUE."
  exit 0
fi

# --- 4. Código e instalación ---
pct exec "$CTID" -- env REPO="$REPO" LC_ALL=C.UTF-8 LANG=C.UTF-8 bash -s <<'EOF'
set -euo pipefail
if [ -d /opt/familyhub/.git ]; then
  cd /opt/familyhub && git fetch -q origin && git checkout -q main && git merge --ff-only -q origin/main
else
  git clone -q -b main "$REPO" /opt/familyhub
fi
bash /opt/familyhub/deploy/instalar.sh
EOF
echo
echo ">>> Listo. CT $CTID · IP $IPCT · puerto 8080. En casa: http://$IPCT:8080"
echo ">>> Siguiente paso: publicar https://familia.cainca.ovh (bloque 3)."
DEPLOY
```

> **Si la instalación se para** (sin Internet, sin espacio, un test que falla…), dice en qué paso y por qué.
> Arréglalo y vuelve a pegar el bloque 2 (o solo
> `pct exec 108 -- bash -c 'cd /opt/familyhub && git pull --ff-only && bash deploy/instalar.sh'`): es repetible, no
> borra datos y conserva `/etc/familyhub.env`. Mientras tanto el PIN inicial está en esa línea
> `FAMILYHUB_PIN_INICIAL` (`pct exec 108 -- grep PIN_INICIAL /etc/familyhub.env`), y al terminar bien se muestra.
> Node.js se instala desde el repositorio oficial de NodeSource (Node 22) y, si falla, desde nodejs.org; el script
> comprueba `node -v` y `npm -v` antes de seguir.

> Si sale `Servicio: failed`, pega la salida de `pct exec 108 -- journalctl -u familyhub -n 50 --no-pager`.

> En `http://IP:8080` el panel funciona, pero **el PIN no** (la cookie de adulto solo viaja por HTTPS porque
> `FAMILYHUB_COOKIE_SECURE=1`). Usa `https://familia.cainca.ovh` en todos los dispositivos.

---

## Bloque 3 · Publicar familia.cainca.ovh en el túnel de Cloudflare (CT 101)

El bloque mira cómo está publicado `protesis.cainca.ovh` y hace lo mismo para `familia.cainca.ovh`:

- **Túnel con `config.yml` local**: hace copia del fichero, añade la regla antes de `http_status:404`, la valida,
  reinicia `cloudflared` e intenta crear el DNS. Si `protesis` pasa por Nginx Proxy Manager, la regla nueva apunta
  al mismo sitio y te dice qué *Proxy Host* crear en NPM.
- **Túnel gestionado desde el panel (`--token`)**: no toca nada y te dice exactamente qué poner en Cloudflare.

```bash
bash <<'CF'
set -euo pipefail
HOST=familia.cainca.ovh
CT_APP=108
CT_PROXY=101
IPCT=$(pct exec $CT_APP -- sh -c "ip -4 -o addr show eth0 | awk '{print \$4}' | cut -d/ -f1")
DEST="http://$IPCT:8080"
echo "Family Hub responde en $DEST: $(pct exec $CT_APP -- curl -fsS http://127.0.0.1:8080/api/salud || echo NO)"
pct exec $CT_PROXY -- env HOST="$HOST" DEST="$DEST" bash -s <<'IN'
set -euo pipefail
CFG=""
for f in /etc/cloudflared/config.yml /etc/cloudflared/config.yaml /root/.cloudflared/config.yml; do
  [ -f "$f" ] && { CFG=$f; break; }
done
if [ -z "$CFG" ] || ! grep -q '^ingress:' "$CFG"; then
  echo
  echo "Túnel gestionado desde el panel de Cloudflare (o en Docker). Hazlo así:"
  echo "  Cloudflare → Zero Trust → Networks → Tunnels → el túnel que usa protesis → Public Hostname → Add"
  echo "  Subdomain: familia · Domain: cainca.ovh · Service: HTTP · URL: ${DEST#http://}"
  echo "  (Si protesis apunta a Nginx Proxy Manager, pon lo mismo que protesis y crea en NPM el Proxy Host"
  echo "   familia.cainca.ovh → $DEST con 'Websockets Support'.)"
  exit 0
fi
SERV_PROT=$(awk '/hostname:[[:space:]]*protesis\.cainca\.ovh/{f=1; next} f && /service:/{print $NF; exit}' "$CFG")
echo "Regla actual de protesis: ${SERV_PROT:-<no encontrada>}"
SERVICIO="$DEST"
NPM=0
if [ -n "$SERV_PROT" ] && ! echo "$SERV_PROT" | grep -q '192\.168\.1\.24'; then
  SERVICIO="$SERV_PROT"; NPM=1   # protesis pasa por un proxy intermedio: se copia
fi
if grep -q "hostname:[[:space:]]*$HOST" "$CFG"; then
  echo "Ya existe la regla para $HOST en $CFG"
else
  COPIA="$CFG.bak-$(date +%Y%m%d-%H%M%S)"
  cp "$CFG" "$COPIA"
  awk -v h="$HOST" -v s="$SERVICIO" '
    /^[[:space:]]*-[[:space:]]*service:[[:space:]]*http_status:404/ && !hecho {
      match($0, /^[[:space:]]*/); sp = substr($0, 1, RLENGTH)
      print sp "- hostname: " h; print sp "  service: " s; hecho = 1
    }
    { print }' "$COPIA" > "$CFG"
  if ! cloudflared tunnel --config "$CFG" ingress validate; then
    cp "$COPIA" "$CFG"; echo "!! La configuración no valida: restaurada la copia $COPIA"; exit 1
  fi
  echo "Regla añadida en $CFG (copia: $COPIA)"
  systemctl restart cloudflared && sleep 3 && echo "cloudflared: $(systemctl is-active cloudflared)"
fi
TUNEL=$(awk '/^tunnel:/{print $2}' "$CFG")
cloudflared tunnel route dns "$TUNEL" "$HOST" 2>&1 | tail -1 || \
  echo "DNS: crea en Cloudflare un CNAME 'familia' → $TUNEL.cfargotunnel.com (proxied), como el de protesis."
if [ "$NPM" = 1 ]; then
  echo
  echo "protesis pasa por Nginx Proxy Manager: crea en NPM el Proxy Host"
  echo "  familia.cainca.ovh → $DEST (scheme http, Websockets Support), igual que protesis."
fi
IN
echo
echo "Comprueba en 1-2 minutos:  curl -sI https://$HOST/api/salud   (debe dar 200)"
CF
```

### Capa extra opcional: Cloudflare Access

El PIN protege lo importante (Config, canjes, ajustes), pero el panel se puede **ver** desde Internet. Si quieres que
solo entre la familia: Cloudflare → Zero Trust → Access → Applications → *Self-hosted* → `familia.cainca.ovh`, con una
política *Allow* para vuestros correos (código por email). En la tablet/panel de pared se inicia sesión una vez y dura
semanas. Para los dispositivos de la red de casa también puedes usar `http://IP:8080` (solo consulta, sin PIN).

---

## Bloque 4 · Actualizar (cuando haya cambios en GitHub)

Hace **copia de seguridad**, trae el código, instala dependencias, compila, pasa **todos los tests** y solo entonces
reinicia y comprueba la salud. Si algo falla antes del reinicio, vuelve a la versión anterior y el servicio sigue
como estaba.

```bash
pct exec 108 -- bash /opt/familyhub/deploy/actualizar.sh
```

---

## Bloque 5 · Copias de seguridad y QNAP

**En el contenedor** ya hay una copia automática cada noche a las 03:30 (`familyhub-copia.timer`): base de datos SQLite
(copia consistente) + exportación JSON, en `/var/lib/familyhub/copias`, guardando 30 días.

```bash
pct exec 108 -- systemctl list-timers familyhub-copia.timer --no-pager     # próxima ejecución
pct exec 108 -- systemctl start familyhub-copia.service                    # hacer una copia ahora
pct exec 108 -- ls -lh /var/lib/familyhub/copias
```

**Al QNAP (Tailscale 100.93.124.62)**: lo hace el host Proxmox, que es quien tiene Tailscale. Sin contraseñas en
ningún fichero: se usa una clave SSH del host autorizada en el QNAP (si ya la tienes para UCESVE, sirve la misma).

```bash
# 1) (una vez) clave SSH del host → QNAP. Cambia 'admin' por tu usuario del QNAP y activa SSH en el QNAP.
[ -f /root/.ssh/id_ed25519 ] || ssh-keygen -q -t ed25519 -N "" -f /root/.ssh/id_ed25519
ssh-copy-id admin@100.93.124.62
ssh admin@100.93.124.62 'mkdir -p /share/Backups/familyhub'

# 2) script y configuración
pct exec 108 -- cat /opt/familyhub/deploy/host-copia-qnap.sh > /usr/local/sbin/familyhub-copia-qnap
chmod 755 /usr/local/sbin/familyhub-copia-qnap
printf 'CT=108\nQNAP_DESTINO=admin@100.93.124.62:/share/Backups/familyhub/\n' > /etc/familyhub-qnap.conf

# 3) probar y programar (cada día a las 04:15)
/usr/local/sbin/familyhub-copia-qnap
echo '15 4 * * * root /usr/local/sbin/familyhub-copia-qnap >> /var/log/familyhub-qnap.log 2>&1' > /etc/cron.d/familyhub-qnap
```

**Restaurar**: en la app, Config → Copias de seguridad → *Restaurar una copia…* con un `.json`. O con la base de datos:

```bash
pct exec 108 -- bash -c 'ls -1t /var/lib/familyhub/copias/*.db | head'      # elige una
pct exec 108 -- bash -c 'C=/var/lib/familyhub/copias/familyhub-AAAAMMDD-HHMMSS.db; systemctl stop familyhub && \
  cp "$C" /var/lib/familyhub/familyhub.db && rm -f /var/lib/familyhub/familyhub.db-wal /var/lib/familyhub/familyhub.db-shm && \
  chown familyhub: /var/lib/familyhub/familyhub.db && systemctl start familyhub'
```

---

## Otras operaciones

- **PIN olvidado**: `pct exec 108 -- familyhub-pin` (pide el nuevo dos veces; cierra las sesiones abiertas).
- **Ver el PIN inicial** (si aún no lo has cambiado): `pct exec 108 -- grep PIN_INICIAL /etc/familyhub.env`.
- **Logs**: `pct exec 108 -- journalctl -u familyhub -n 100 --no-pager`.
- **Google Calendar (opcional, solo lectura)**: crea un OAuth Client ID *Web application* con origen
  `https://familia.cainca.ovh`, ponlo en `FAMILYHUB_GOOGLE_CLIENT_ID=` de `/etc/familyhub.env` y
  `pct exec 108 -- systemctl restart familyhub`. No hace falta recompilar. Nunca pongas un *client secret*.
- **Empezar de cero** (borra los datos de verdad; haz antes una copia):
  `pct exec 108 -- bash -c 'systemctl stop familyhub && rm -f /var/lib/familyhub/familyhub.db* && systemctl start familyhub'`.
  Arranca con la semilla de `FAMILYHUB_SEMILLA` y el PIN de `FAMILYHUB_PIN_INICIAL`.

---

## Pantalla de pared: Echo Show 15

1. En el Echo Show, abre el navegador **Silk** y ve a `http://192.168.1.27:8080/pantalla` (la IP del CT 108 en casa).
   Usa la dirección local y no `https://familia.cainca.ovh`, para que la pantalla no dependa de Internet ni de
   Cloudflare.
2. Ponla en horizontal. La vista está pensada para 1920×1080: hoy y mañana en grande, la semana resumida abajo y la
   compra pendiente.
3. Añádela a favoritos o a la pantalla de inicio de Silk para volver a abrirla con un toque.

La vista es de **solo lectura** y **no pide PIN**, igual que todo lo que se puede ver en el panel. Se actualiza sola
cada 30 s y recarga la página cada 6 h. Desde Internet, `https://familia.cainca.ovh/pantalla` enseña lo mismo; si no
quieres que se vea desde fuera, pon Cloudflare Access (arriba); ten en cuenta que
Access pediría iniciar sesión también en el Echo Show.

Para tener a las 4 personas (Pablo, Estefi, Laura y Álvaro) en «quién come en casa», añade a Estefi en
Config → Familia como adulta, sin rutinas.
