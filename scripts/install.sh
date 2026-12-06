#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────────
#  Astro Hosting — instalador para Linux (VPS, servidor dedicado o tu PC)
#
#  Instalación rápida:
#    curl -fsSL https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.sh | sudo bash
#
#  Opciones (pásalas después de "bash -s --"):
#    --domain panel.tudominio.com   HTTPS automático para el panel con Caddy (Let's Encrypt)
#    --port 8080                    Puerto del panel (por defecto 8080)
#    --no-panel                     Solo daemon + CLI (sin panel web)
#    --relay                        Instala SOLO un relay Astro Tunnel (para un VPS barato que oculta tu IP)
#    --docker                       Instala Docker y usa contenedores aislados para cada servidor
#    --java "21 17"                 Versiones de Java a instalar (por defecto: 21 17)
#    --dir /opt/astro               Carpeta de instalación
#    --branch main                  Rama/etiqueta de GitHub
#    --no-service                   No crear el servicio systemd
#    --uninstall                    Desinstalar (conserva los datos en /var/lib/astro)
# ──────────────────────────────────────────────────────────────────────────────
set -euo pipefail

REPO="AstroSoftwareMoon/Astro-Minecraft-Free-Hosting"
DIR="/opt/astro"
DATA="/var/lib/astro"
BRANCH="HEAD"
PORT="8080"
DOMAIN=""
MODE="panel"
DOCKER=0
SERVICE=1
JAVA_VERSIONS="21 17"
NODE_MAJOR=22

c_v=$'\e[38;5;141m'; c_c=$'\e[36m'; c_g=$'\e[32m'; c_y=$'\e[33m'; c_r=$'\e[31m'; c_d=$'\e[2m'; c_b=$'\e[1m'; c_0=$'\e[0m'
[ -t 1 ] || { c_v=; c_c=; c_g=; c_y=; c_r=; c_d=; c_b=; c_0=; }
step() { printf '\n%s▸ %s%s\n' "$c_v$c_b" "$*" "$c_0"; }
ok()   { printf '  %s✔%s %s\n' "$c_g" "$c_0" "$*"; }
warn() { printf '  %s!%s %s\n' "$c_y" "$c_0" "$*"; }
die()  { printf '\n%s✖ %s%s\n' "$c_r" "$*" "$c_0" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift ;;
    --port) PORT="${2:-}"; shift ;;
    --no-panel) MODE="headless" ;;
    --relay) MODE="relay" ;;
    --docker) DOCKER=1 ;;
    --java) JAVA_VERSIONS="${2:-}"; shift ;;
    --dir) DIR="${2:-}"; shift ;;
    --branch) BRANCH="${2:-}"; shift ;;
    --no-service) SERVICE=0 ;;
    --uninstall) MODE="uninstall" ;;
    -h|--help) sed -n '2,22p' "$0" 2>/dev/null || true; exit 0 ;;
    *) die "Opción desconocida: $1" ;;
  esac
  shift
done

cat <<EOF
${c_v}${c_b}
      ✦    _        _
     / \\  ___| |_ _ __ ___
    / _ \\/ __| __| '__/ _ \\    ${c_0}${c_b}Astro Hosting${c_v}${c_b}
   / ___ \\__ \\ |_| | | (_) |   ${c_0}${c_d}Minecraft hosting gratis y autoalojado${c_v}${c_b}
  /_/   \\_\\___/\\__|_|  \\___/
${c_0}
EOF

[ "$(id -u)" -eq 0 ] || die "Ejecuta el instalador como root (sudo)."
[ "$(uname -s)" = "Linux" ] || die "Este instalador es para Linux. En Windows usa scripts/install.ps1; en macOS mira docs/INSTALL.md."
command -v systemctl >/dev/null 2>&1 || { warn "systemd no encontrado: no se creará el servicio."; SERVICE=0; }

# ── uninstall ────────────────────────────────────────────────────────────────
if [ "$MODE" = "uninstall" ]; then
  step "Desinstalando Astro"
  for s in astro astro-relay; do
    systemctl disable --now "$s" 2>/dev/null || true
    rm -f "/etc/systemd/system/$s.service"
  done
  systemctl daemon-reload 2>/dev/null || true
  rm -rf "$DIR" /usr/local/bin/astro
  ok "Programa eliminado. Tus servidores y copias siguen en $DATA (bórralo a mano si quieres)."
  exit 0
fi

# ── package manager ──────────────────────────────────────────────────────────
PM=""
for p in apt-get dnf yum pacman zypper apk; do command -v "$p" >/dev/null 2>&1 && { PM="$p"; break; }; done
[ -n "$PM" ] || die "No se reconoce el gestor de paquetes de esta distro."
pkg_install() {
  case "$PM" in
    apt-get) DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@" >/dev/null ;;
    dnf|yum) "$PM" install -y -q "$@" >/dev/null ;;
    pacman) pacman -Sy --noconfirm --needed "$@" >/dev/null ;;
    zypper) zypper -q -n install "$@" >/dev/null ;;
    apk) apk add -q "$@" >/dev/null ;;
  esac
}

step "Dependencias del sistema"
[ "$PM" = "apt-get" ] && apt-get update -qq >/dev/null
pkg_install curl tar ca-certificates || true
command -v git >/dev/null 2>&1 || pkg_install git || true
ok "curl, tar, git"

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) ARCH_J="x64" ;;
  aarch64|arm64) ARCH_J="aarch64" ;;
  armv7l) ARCH_J="arm" ;;
  *) ARCH_J="" ;;
esac
LIBC="linux"; [ "$PM" = "apk" ] && LIBC="alpine-linux"

# ── Node.js ──────────────────────────────────────────────────────────────────
step "Node.js"
node_ok() { command -v node >/dev/null 2>&1 && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ]; }
if node_ok; then
  ok "Node.js $(node -v) ya instalado"
else
  case "$PM" in
    apt-get)
      curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - >/dev/null
      pkg_install nodejs ;;
    dnf|yum)
      curl -fsSL "https://rpm.nodesource.com/setup_${NODE_MAJOR}.x" | bash - >/dev/null
      pkg_install nodejs ;;
    pacman) pkg_install nodejs npm ;;
    zypper) pkg_install "nodejs${NODE_MAJOR}" || pkg_install nodejs20 ;;
    apk) pkg_install nodejs npm ;;
  esac
  node_ok || die "No se pudo instalar Node.js >= 18. Instálalo a mano: https://nodejs.org"
  ok "Node.js $(node -v)"
fi
command -v npm >/dev/null 2>&1 || pkg_install npm || true

# ── Astro ────────────────────────────────────────────────────────────────────
step "Descargando Astro Hosting"
if [ -d "$DIR/.git" ] && command -v git >/dev/null 2>&1; then
  git -C "$DIR" fetch -q --depth 1 origin "$BRANCH" && git -C "$DIR" reset -q --hard FETCH_HEAD
  ok "Actualizado en $DIR"
elif command -v git >/dev/null 2>&1; then
  rm -rf "$DIR.new"
  if [ "$BRANCH" = "HEAD" ]; then git clone -q --depth 1 "https://github.com/$REPO.git" "$DIR.new"
  else git clone -q --depth 1 --branch "$BRANCH" "https://github.com/$REPO.git" "$DIR.new"; fi
  rm -rf "$DIR" && mv "$DIR.new" "$DIR"
  ok "Clonado en $DIR"
else
  rm -rf "$DIR.new" && mkdir -p "$DIR.new"
  curl -fsSL "https://github.com/$REPO/archive/$BRANCH.tar.gz" | tar -xz -C "$DIR.new" --strip-components=1
  rm -rf "$DIR" && mv "$DIR.new" "$DIR"
  ok "Descargado en $DIR"
fi
(cd "$DIR" && npm install --omit=dev --no-audit --no-fund --loglevel=error >/dev/null)
chmod +x "$DIR/bin/astro.js"
ok "Dependencias de Node instaladas"

# ── system user + wrapper ────────────────────────────────────────────────────
if ! id astro >/dev/null 2>&1; then
  if command -v useradd >/dev/null 2>&1; then useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin astro
  else adduser -S -h "$DATA" -s /sbin/nologin astro; fi
fi
mkdir -p "$DATA"
chown -R astro:astro "$DATA"
chmod 750 "$DATA"

cat >/usr/local/bin/astro <<EOF
#!/usr/bin/env bash
# Astro Hosting CLI — todos los datos viven en $DATA
export ASTRO_HOME="\${ASTRO_HOME:-$DATA}"
if [ "\$(id -u)" -eq 0 ] && id astro >/dev/null 2>&1 && command -v runuser >/dev/null 2>&1 && [ "\${1:-}" != "service" ]; then
  exec runuser -u astro -- env ASTRO_HOME="\$ASTRO_HOME" "$(command -v node)" "$DIR/bin/astro.js" "\$@"
fi
exec "$(command -v node)" "$DIR/bin/astro.js" "\$@"
EOF
chmod 755 /usr/local/bin/astro
ok "Comando 'astro' disponible"

# ── relay-only mode ──────────────────────────────────────────────────────────
if [ "$MODE" = "relay" ]; then
  step "Configurando Astro Relay (oculta la IP de tu casa)"
  if [ "$SERVICE" -eq 1 ]; then
    cat >/etc/systemd/system/astro-relay.service <<EOF
[Unit]
Description=Astro Relay - Minecraft tunnel relay
After=network-online.target
Wants=network-online.target

[Service]
User=astro
Environment=ASTRO_HOME=$DATA
ExecStart=$(command -v node) $DIR/bin/astro.js relay
Restart=always
RestartSec=3
LimitNOFILE=65535
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DATA
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
    systemctl daemon-reload
    systemctl enable --now astro-relay >/dev/null 2>&1
    for _ in $(seq 1 20); do [ -f "$DATA/relay.json" ] && break; sleep 0.5; done
  fi
  TOKEN="$(node -p "require('$DATA/relay.json').token" 2>/dev/null || echo '<ejecuta: astro relay>')"
  CPORT="$(node -p "require('$DATA/relay.json').controlPort" 2>/dev/null || echo 7000)"
  IP="$(curl -fsS4 --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
  if command -v ufw >/dev/null 2>&1 && ufw status | grep -q active; then
    ufw allow "$CPORT"/tcp >/dev/null; ufw allow 25565:25665/tcp >/dev/null; ok "Firewall (ufw) abierto: $CPORT y 25565-25665"
  elif command -v firewall-cmd >/dev/null 2>&1; then
    firewall-cmd -q --permanent --add-port="$CPORT"/tcp --add-port=25565-25665/tcp && firewall-cmd -q --reload; ok "Firewall (firewalld) abierto"
  else
    warn "Abre en tu firewall/proveedor: TCP $CPORT y TCP 25565-25665"
  fi
  cat <<EOF

${c_g}${c_b}✔ Relay listo.${c_0}

  En el panel de tu PC/servidor → ${c_b}Red → Túnel${c_0}, o en terminal:
    ${c_c}astro tunnel <servidor> ${IP}:${CPORT} ${TOKEN}${c_0}

  Los jugadores entrarán por ${c_b}${IP}:<puerto>${c_0} (o tu dominio) y nunca verán tu IP real.
  Logs: ${c_d}journalctl -u astro-relay -f${c_0}
EOF
  exit 0
fi

# ── Java ─────────────────────────────────────────────────────────────────────
step "Java (Eclipse Temurin)"
if [ -z "$ARCH_J" ]; then
  warn "Arquitectura $ARCH no soportada por Temurin; instala Java a mano."
else
  mkdir -p /opt/java
  for v in $JAVA_VERSIONS; do
    if [ -x "/opt/java/temurin-$v/bin/java" ]; then ok "Java $v ya instalado"; continue; fi
    tmp="$(mktemp -d)"
    if curl -fsSL "https://api.adoptium.net/v3/binary/latest/$v/ga/$LIBC/$ARCH_J/jre/hotspot/normal/eclipse" -o "$tmp/jre.tar.gz"; then
      mkdir -p "/opt/java/temurin-$v"
      tar -xzf "$tmp/jre.tar.gz" -C "/opt/java/temurin-$v" --strip-components=1
      ok "Java $v → /opt/java/temurin-$v"
    else
      warn "No se pudo descargar Java $v (puedes instalarlo luego)."
    fi
    rm -rf "$tmp"
  done
fi

# ── Docker (optional) ────────────────────────────────────────────────────────
if [ "$DOCKER" -eq 1 ]; then
  step "Docker"
  if ! command -v docker >/dev/null 2>&1; then
    curl -fsSL https://get.docker.com | sh >/dev/null 2>&1 || warn "No se pudo instalar Docker automáticamente"
  fi
  if command -v docker >/dev/null 2>&1; then
    systemctl enable --now docker >/dev/null 2>&1 || true
    usermod -aG docker astro 2>/dev/null || true
    ok "Docker $(docker --version | awk '{print $3}' | tr -d ,) — los servidores nuevos podrán usar contenedores"
  fi
fi

# ── configuration ────────────────────────────────────────────────────────────
step "Configuración"
PUBLIC_URL=""; HOST="0.0.0.0"; TRUST=false
if [ -n "$DOMAIN" ]; then PUBLIC_URL="https://$DOMAIN"; HOST="127.0.0.1"; TRUST=true; fi
PANEL=true; [ "$MODE" = "headless" ] && PANEL=false
RUNTIME=native; [ "$DOCKER" -eq 1 ] && command -v docker >/dev/null 2>&1 && RUNTIME=docker
runuser -u astro -- env ASTRO_HOME="$DATA" node --input-type=module -e "
  const { loadConfig, updateConfig } = await import('$DIR/src/config.js');
  loadConfig();
  updateConfig({ panel: { enabled: $PANEL, port: $PORT, host: '$HOST', publicUrl: '$PUBLIC_URL', trustProxy: $TRUST }, runtime: '$RUNTIME' });
"
ok "Panel: $([ "$PANEL" = true ] && echo "puerto $PORT" || echo desactivado) · runtime: $RUNTIME · datos: $DATA"

# ── HTTPS with Caddy (optional) ──────────────────────────────────────────────
if [ -n "$DOMAIN" ]; then
  step "HTTPS para $DOMAIN (Caddy)"
  if ! command -v caddy >/dev/null 2>&1; then
    case "$PM" in
      apt-get)
        pkg_install debian-keyring debian-archive-keyring apt-transport-https gnupg || true
        curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
        curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' >/etc/apt/sources.list.d/caddy-stable.list
        apt-get update -qq >/dev/null; pkg_install caddy ;;
      dnf|yum) "$PM" install -y -q 'dnf-command(copr)' >/dev/null 2>&1 || true; dnf copr enable -y @caddy/caddy >/dev/null 2>&1 || true; pkg_install caddy ;;
      *) pkg_install caddy ;;
    esac
  fi
  if command -v caddy >/dev/null 2>&1; then
    cat >/etc/caddy/Caddyfile <<EOF
$DOMAIN {
  encode zstd gzip
  reverse_proxy 127.0.0.1:$PORT
}
EOF
    systemctl enable --now caddy >/dev/null 2>&1 || true
    systemctl reload caddy >/dev/null 2>&1 || true
    ok "https://$DOMAIN → panel (certificado automático). Apunta un registro A de $DOMAIN a este servidor."
  else
    warn "No se pudo instalar Caddy. Usa cualquier proxy inverso hacia 127.0.0.1:$PORT."
  fi
fi

# ── service ──────────────────────────────────────────────────────────────────
if [ "$SERVICE" -eq 1 ]; then
  step "Servicio systemd"
  chown -R astro:astro "$DATA"
  ASTRO_HOME="$DATA" node "$DIR/bin/astro.js" service install --user astro >/dev/null
  ok "astro.service activo (arranca con el sistema). Logs: journalctl -u astro -f"
fi

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q active; then
  [ -z "$DOMAIN" ] && [ "$PANEL" = true ] && ufw allow "$PORT"/tcp >/dev/null
  [ -n "$DOMAIN" ] && ufw allow 80,443/tcp >/dev/null
  ok "Firewall (ufw) actualizado"
fi

# ── done ─────────────────────────────────────────────────────────────────────
IP="$(hostname -I 2>/dev/null | awk '{print $1}')"; IP="${IP:-localhost}"
URL="${PUBLIC_URL:-http://$IP:$PORT}"
CODE=""
for _ in $(seq 1 30); do [ -f "$DATA/setup.token" ] && { CODE="$(cat "$DATA/setup.token")"; break; }; sleep 0.5; done

cat <<EOF

${c_g}${c_b}✔ Astro Hosting instalado.${c_0}
EOF
if [ "$PANEL" = true ]; then
cat <<EOF

  Panel:            ${c_c}${c_b}$URL${c_0}
  Código de setup:  ${c_b}${CODE:-ejecuta: astro setup}${c_0}   ${c_d}(crea tu cuenta de administrador con él)${c_0}
EOF
fi
cat <<EOF

  Desde la terminal:
    ${c_c}astro setup${c_0}                                     ${c_d}asistente interactivo${c_0}
    ${c_c}astro create Survival --software paper --accept-eula${c_0}
    ${c_c}astro start Survival && astro console Survival${c_0}

  ${c_y}Protege tu IP:${c_0} instala un relay en un VPS barato con
    ${c_d}curl -fsSL https://raw.githubusercontent.com/$REPO/HEAD/scripts/install.sh | sudo bash -s -- --relay${c_0}

  ¿Te gusta? Dale una ⭐ → https://github.com/$REPO
EOF
