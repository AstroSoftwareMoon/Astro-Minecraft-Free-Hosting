# Instalación

Astro funciona en **Linux, Windows y macOS** (x64 y ARM) con **Node.js ≥ 18**. Para ejecutar servidores de Minecraft necesitas además **Java** (el instalador lo pone por ti) o **Docker**.

| Versión de Minecraft | Java necesario |
|---|---|
| 1.20.5 → última | 21 |
| 1.18 → 1.20.4 | 17 |
| 1.17 | 16 (o 17) |
| ≤ 1.16.5 | 8 (o 11) |

Astro detecta los Java instalados (`astro java`) y elige el correcto para cada servidor.

## Linux (VPS, dedicado o PC)

```bash
curl -fsSL https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.sh | sudo bash
```

Qué hace:

1. Instala `curl`, `git`, **Node.js 22** (NodeSource o el paquete de tu distro).
2. Descarga Astro en `/opt/astro` y crea el comando `/usr/local/bin/astro`.
3. Crea el usuario de sistema **`astro`** (sin shell); los datos viven en **`/var/lib/astro`**.
4. Descarga **Java 21 y 17** (Eclipse Temurin) en `/opt/java/`.
5. Crea y arranca el servicio **`astro.service`** (systemd).
6. Te muestra la **URL del panel** y el **código de configuración** de un solo uso.

Distros probadas: Ubuntu 20.04+, Debian 11+, Fedora, Rocky/Alma, Arch, openSUSE. Alpine funciona sin systemd (`--no-service`).

### Opciones

| Opción | Qué hace |
|---|---|
| `--domain panel.ejemplo.com` | Instala **Caddy** y sirve el panel por **HTTPS** con certificado automático. El panel pasa a escuchar solo en `127.0.0.1`. |
| `--port 8080` | Puerto del panel. |
| `--no-panel` | Sin panel web: solo daemon + CLI. |
| `--docker` | Instala Docker; cada servidor corre en su contenedor con límites de RAM/CPU. |
| `--relay` | Instala **solo un relay** de Astro Tunnel (ver [TUNNEL.md](TUNNEL.md)). |
| `--java "21 17 8"` | Versiones de Java a instalar. |
| `--dir /opt/astro` | Carpeta del programa. |
| `--branch main` | Rama o etiqueta. |
| `--no-service` | No crea el servicio systemd. |
| `--uninstall` | Desinstala (conserva `/var/lib/astro`). |

Las opciones se pasan así: `curl -fsSL …/install.sh | sudo bash -s -- --domain panel.ejemplo.com --docker`

### Actualizar

Vuelve a ejecutar el instalador: actualiza el código y conserva tus datos y configuración.

### Comandos útiles

```bash
sudo systemctl status astro      # estado
sudo journalctl -u astro -f      # logs
sudo systemctl restart astro     # reiniciar (los servidores se apagan guardando el mundo)
astro doctor                     # diagnóstico
```

## Windows 10 / 11

En **PowerShell** (no hace falta abrirlo como administrador):

```powershell
irm https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.ps1 | iex
```

- Instala **Node.js LTS** y **Java 21 y 17** con `winget`.
- Copia Astro en `%LOCALAPPDATA%\Astro\app` y añade el comando `astro` a tu PATH.
- Crea la tarea programada **AstroHosting** para que arranque al iniciar sesión.
- Datos en `%USERPROFILE%\.astro-hosting`.

Para desinstalar: descarga el script y ejecuta `.\install.ps1 -Uninstall`.

> Si es tu PC de casa, **no abras puertos en el router**: usa [Astro Tunnel](TUNNEL.md).

## macOS

```bash
brew install node openjdk@21
git clone https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting.git ~/astro
cd ~/astro && npm install && npm link
astro start
```

Para que arranque solo, crea un LaunchAgent o usa `pm2 start "astro start" && pm2 save`.

## Docker

```bash
git clone https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting.git
cd Astro-Minecraft-Free-Hosting
docker compose up -d
docker compose logs astro     # código de configuración
```

- Imagen con **Java 8, 17 y 21** y Node.js.
- Datos en el volumen `astro-data` (`/data` dentro del contenedor).
- Puertos publicados: `8080` (panel) y `25565-25575` (servidores). Cambia el rango en `docker-compose.yml` si necesitas más.
- Para HTTPS descomenta el servicio `caddy` y edita `docker/Caddyfile`.

Dentro del contenedor los servidores usan el runtime **nativo** (no Docker-in-Docker).

## Manual

```bash
git clone https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting.git
cd Astro-Minecraft-Free-Hosting
npm install --omit=dev
node bin/astro.js setup     # asistente
node bin/astro.js start
```

## Primer inicio

1. Abre la URL del panel (por defecto `http://IP:8080`).
2. Introduce el **código de configuración** que aparece en la terminal / logs (también está en `<datos>/setup.token`).
3. Crea tu usuario administrador. Recomendado: activa **2FA** en *Mi cuenta*.
4. Pulsa **Nuevo servidor**, elige el software y la versión, acepta el EULA y listo.

Sin panel: `astro setup` hace lo mismo en la terminal.

## Variables de entorno

| Variable | Por defecto | Uso |
|---|---|---|
| `ASTRO_HOME` | `/var/lib/astro` (root en Linux) o `~/.astro-hosting` | Carpeta de datos |
| `ASTRO_PORT` | `8080` | Puerto del panel |
| `ASTRO_HOST` | `0.0.0.0` | Interfaz del panel |
| `ASTRO_RUNTIME` | `native` | `native` o `docker` |
| `ASTRO_URL` / `ASTRO_TOKEN` | — | Usar el CLI contra un panel remoto |

## Puertos

| Puerto | Para qué | ¿Abrir a Internet? |
|---|---|---|
| 8080/TCP | Panel web | Mejor detrás de HTTPS (`--domain`) o solo en tu red |
| 25565+/TCP | Servidores de Minecraft | Solo si **no** usas túnel |
| 7000/TCP | Control del relay | Solo en el VPS relay |
