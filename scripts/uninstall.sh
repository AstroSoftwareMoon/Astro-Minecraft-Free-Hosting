#!/usr/bin/env bash
# Desinstala Astro Hosting (conserva tus servidores en /var/lib/astro).
#   curl -fsSL https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/uninstall.sh | sudo bash
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Ejecuta con sudo" >&2; exit 1; }
for s in astro astro-relay; do
  systemctl disable --now "$s" 2>/dev/null || true
  rm -f "/etc/systemd/system/$s.service"
done
systemctl daemon-reload 2>/dev/null || true
rm -rf /opt/astro /usr/local/bin/astro
echo "✔ Astro desinstalado. Datos conservados en /var/lib/astro (bórralos con: sudo rm -rf /var/lib/astro)"
