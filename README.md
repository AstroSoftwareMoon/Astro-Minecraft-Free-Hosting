<div align="center">

<img src="assets/banner.png" alt="Astro Hosting — hosting de Minecraft gratis y autoalojado" width="100%">

# Astro Hosting

**Tu propio hosting de Minecraft gratis: en tu PC o en tu VPS, con un panel moderno tipo Pterodactyl, CLI completo y túnel que oculta tu IP.**

[![CI](https://img.shields.io/github/actions/workflow/status/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/ci.yml?branch=main&label=tests&logo=github&style=flat-square)](https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/actions)
[![License: MIT](https://img.shields.io/badge/licencia-MIT-8b5cf6?style=flat-square)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A518-3fb950?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Minecraft](https://img.shields.io/badge/Minecraft-1.8%20→%201.21+-62b47a?style=flat-square)](#-software-soportado)
[![Plataformas](https://img.shields.io/badge/Linux%20%7C%20Windows%20%7C%20macOS%20%7C%20Docker-supported-22d3ee?style=flat-square)](#-instalación)
[![Stars](https://img.shields.io/github/stars/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting?style=flat-square&color=f5c518&logo=github)](https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/stargazers)

[Instalación](#-instalación) · [Capturas](#-capturas) · [Proteger tu IP](#-tu-ip-protegida-astro-tunnel) · [Dominio](#-tu-propio-dominio) · [CLI](#-todo-desde-la-terminal) · [FAQ](#-preguntas-frecuentes) · [English](#-english)

</div>

---

## ✨ ¿Qué es?

**Astro Hosting** convierte cualquier ordenador —tu PC de casa, un portátil viejo, una Raspberry Pi o un VPS— en un **hosting profesional de servidores de Minecraft**. Sin pagar a nadie, sin anuncios, sin colas de espera y **sin exponer tu IP**.

- 🖥️ **Panel web precioso** (tipo Pterodactyl) con consola en tiempo real, archivos, plugins, jugadores, backups…
- ⌨️ **O sin panel**: todo se puede hacer desde la terminal con el comando `astro`.
- 🛡️ **Astro Tunnel**: tus jugadores se conectan a un relay, **nunca a tu casa**. Adiós DDoS a tu router.
- 🌐 **Tu dominio** (`play.tuserver.com`) configurado automáticamente con Cloudflare, incluido el registro SRV.
- 🧩 **Tienda de plugins y mods** con un clic: Modrinth, Hangar y SpigotMC.
- 👥 **Multiusuario**: cuentas con límites, subusuarios por servidor, 2FA y auditoría.
- 📦 **Ligero**: Node.js + una sola dependencia. Sin base de datos, sin PHP, sin Redis, sin Wings.

> [!TIP]
> Si este proyecto te ayuda, **dale una ⭐**. Es lo que hace que más gente lo encuentre.

## 🚀 Instalación

### Linux (VPS o PC) — un comando

```bash
curl -fsSL https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.sh | sudo bash
```

Instala Node.js, Java 21 + 17 (Temurin), crea el usuario de sistema `astro`, el servicio `systemd` y el comando `astro`. Al terminar te muestra la URL del panel y el **código de configuración** para crear tu cuenta de administrador.

<details>
<summary><b>Opciones del instalador</b></summary>

```bash
# Panel con HTTPS automático en tu dominio (Caddy + Let's Encrypt)
curl -fsSL .../install.sh | sudo bash -s -- --domain panel.tudominio.com

# Cada servidor en su propio contenedor Docker (límites de CPU/RAM aislados)
curl -fsSL .../install.sh | sudo bash -s -- --docker

# Solo terminal, sin panel web
curl -fsSL .../install.sh | sudo bash -s -- --no-panel

# Solo un relay (en un VPS barato) para ocultar la IP de tu casa
curl -fsSL .../install.sh | sudo bash -s -- --relay

# Otras: --port 8080 · --java "21 17 8" · --branch main · --no-service · --uninstall
```
</details>

### Windows 10/11 — un comando (PowerShell)

```powershell
irm https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.ps1 | iex
```

Instala Node.js LTS y Java con `winget`, añade el comando `astro`, arranca Astro al iniciar sesión y abre el panel en tu navegador.

### Docker

```bash
git clone https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting.git
cd Astro-Minecraft-Free-Hosting
docker compose up -d
docker compose logs astro   # aquí verás el código de configuración
```

La imagen incluye Java 8, 17 y 21, así que sirve para cualquier versión de Minecraft.

### Manual (cualquier sistema con Node.js ≥ 18)

```bash
git clone https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting.git
cd Astro-Minecraft-Free-Hosting && npm install
npm link            # opcional: comando global "astro"
astro setup         # asistente interactivo (o ve directo a: astro start)
```

Guía completa: **[docs/INSTALL.md](docs/INSTALL.md)**

## 📸 Capturas

<table>
<tr>
<td width="50%"><img src="assets/screenshots/dashboard.png" alt="Panel de inicio"><p align="center"><b>Panel</b> — todos tus servidores en vivo</p></td>
<td width="50%"><img src="assets/screenshots/console.png" alt="Consola"><p align="center"><b>Consola</b> en tiempo real con colores, TPS, CPU y RAM</p></td>
</tr>
<tr>
<td><img src="assets/screenshots/plugins.png" alt="Tienda de plugins"><p align="center"><b>Tienda de plugins</b>: Modrinth, Hangar y SpigotMC</p></td>
<td><img src="assets/screenshots/players.png" alt="Jugadores"><p align="center"><b>Jugadores</b>: OP, kick, ban, whitelist con un clic</p></td>
</tr>
<tr>
<td><img src="assets/screenshots/network-tunnel.png" alt="Red y túnel"><p align="center"><b>Red</b>: túnel que oculta tu IP + dominio propio</p></td>
<td><img src="assets/screenshots/create.png" alt="Crear servidor"><p align="center"><b>Crear servidor</b>: Paper, Purpur, Fabric, Folia, Velocity…</p></td>
</tr>
<tr>
<td><img src="assets/screenshots/files.png" alt="Archivos"><p align="center"><b>Archivos</b>: subir, arrastrar, descomprimir .zip</p></td>
<td><img src="assets/screenshots/editor.png" alt="Editor"><p align="center"><b>Editor</b> integrado (Ctrl+S para guardar)</p></td>
</tr>
<tr>
<td><img src="assets/screenshots/backups.png" alt="Copias de seguridad"><p align="center"><b>Backups</b> en caliente con rotación automática</p></td>
<td><img src="assets/screenshots/schedules.png" alt="Tareas programadas"><p align="center"><b>Tareas programadas</b> (cron): reinicios, avisos, backups</p></td>
</tr>
<tr>
<td><img src="assets/screenshots/properties.png" alt="server.properties"><p align="center"><b>server.properties</b> con formulario o texto</p></td>
<td><img src="assets/screenshots/users.png" alt="Usuarios"><p align="center"><b>Usuarios</b> con límites de servidores y RAM</p></td>
</tr>
<tr>
<td><img src="assets/screenshots/cli.png" alt="CLI"><p align="center"><b>CLI</b>: todo sin abrir el navegador</p></td>
<td><img src="assets/screenshots/login.png" alt="Inicio de sesión"><p align="center"><b>Login</b> con 2FA (TOTP)</p></td>
</tr>
</table>

<p align="center"><img src="assets/screenshots/mobile.png" alt="Versión móvil" width="260"><br><sub>Funciona perfecto en el móvil</sub></p>

## 🧰 Funciones

| | |
|---|---|
| **Servidores** | Paper, Purpur, Folia, Fabric, Vanilla, Velocity o tu propio `.jar`. Descarga verificada por checksum. Java correcto elegido automáticamente (8/16/17/21). Flags de Aikar. Auto-arranque y auto-reinicio si se cae. |
| **Consola** | En tiempo real por WebSocket, colores ANSI y `§`, historial de comandos, TPS, jugadores, CPU, RAM y disco. |
| **Plugins y mods** | Busca e instala desde **Modrinth**, **Hangar** (PaperMC) y **SpigotMC**, filtrado por tu versión y loader. Activa/desactiva o borra con un clic. Mods de Fabric van a `mods/` automáticamente. |
| **Jugadores** | Conectados ahora (con caras), OPs, whitelist, baneos, jugadores recientes. OP / kick / ban / pardon sin tocar comandos. |
| **Archivos** | Explorador con subida por arrastrar, multiselección, renombrar, descomprimir `.zip`, descargar y editor de texto. Protección contra *path traversal* y symlinks. |
| **Backups** | `.tar.gz` en caliente (`save-off` / `save-all flush`), rotación automática, restaurar con un clic. |
| **Tareas (cron)** | Comandos, anuncios, reinicios, encender/apagar y backups con expresiones cron y presets. |
| **Red** | Astro Tunnel (IP oculta, IP real del jugador vía PROXY protocol), dominio con Cloudflare (A/AAAA/CNAME + SRV), direcciones locales. |
| **Usuarios** | Admins y usuarios con límites de servidores y RAM, subusuarios por servidor, 2FA TOTP, API keys, auditoría. |
| **Aislamiento** | Runtime **nativo** o **Docker** (límite de RAM/CPU/procesos, `cap-drop ALL`, `no-new-privileges`). |
| **Seguridad** | scrypt, sesiones firmadas HttpOnly + SameSite, CSRF, CSP estricta, rate limiting, código de setup de un solo uso. |
| **Idiomas** | Español e inglés (cada usuario elige el suyo). |

## 🛡️ Tu IP protegida: Astro Tunnel

Abrir el puerto 25565 en tu router significa que **cualquier jugador puede ver la IP de tu casa** (y atacarla). Astro lo resuelve con un túnel propio:

```
  Jugadores ──▶  Relay (VPS barato / gratis)  ◀══ túnel cifrado por token ══  Tu PC con Astro
                 play.tuserver.com:25565            (conexión SALIENTE)        sin puertos abiertos
```

- Tu PC **solo hace conexiones salientes**: no abres ningún puerto del router.
- Los jugadores solo ven la IP del relay. Si alguien ataca, ataca al relay.
- Autenticación HMAC con token, reconexión automática.
- Con **PROXY protocol v2** tu servidor ve la IP real de cada jugador (para bans).

**1.** En un VPS (vale uno de 1 €/mes o el free tier de Oracle/Google Cloud):

```bash
curl -fsSL https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.sh | sudo bash -s -- --relay
```

**2.** En tu PC, en el panel → **Red → Túnel**, o en terminal:

```bash
astro tunnel Survival 203.0.113.10:7000 TOKEN_DEL_RELAY
```

Más detalles, alternativas (playit.gg, Cloudflare Spectrum, WireGuard) y la explicación del PROXY protocol en **[docs/TUNNEL.md](docs/TUNNEL.md)**.

## 🌐 Tu propio dominio

En **Red → Dominio** escribe `play.tudominio.com`. Con un token de Cloudflare, Astro crea los registros por ti (A/AAAA o CNAME, y SRV si el puerto no es 25565). Sin Cloudflare, te muestra exactamente qué registros crear en tu proveedor.

```bash
astro domain Survival play.tudominio.com --cloudflare
```

👉 **[docs/DOMAIN.md](docs/DOMAIN.md)**

## ⌨️ Todo desde la terminal

¿No quieres panel? Instala con `--no-panel` y usa solo el CLI:

```bash
astro create Survival --software paper --version 1.21.4 --memory 4096 --accept-eula
astro start Survival
astro console Survival             # consola interactiva (Ctrl+C para salir)
astro plugins search Survival luckperms
astro plugins install Survival luckperms --source modrinth
astro players Survival             # quién está conectado
astro player Survival op Steve
astro backup Survival create
astro schedule Survival add "0 4 * * *" restart
astro tunnel Survival 203.0.113.10:7000 TOKEN
astro ls                           # todos los servidores, CPU, RAM y jugadores
astro doctor                       # diagnóstico: Java, puertos, Docker…
```

El CLI también controla servidores **remotos**: `astro login https://panel.tudominio.com` con una API key.
Referencia completa: **[docs/CLI.md](docs/CLI.md)**

## 🧱 Software soportado

| Software | Tipo | Versiones |
|---|---|---|
| **Paper** | Plugins (Bukkit/Spigot/Paper) | 1.8 → última |
| **Purpur** | Plugins, más opciones de gameplay | 1.14 → última |
| **Folia** | Plugins, multihilo por regiones | 1.19.4 → última |
| **Fabric** | Mods | 1.14 → última |
| **Vanilla** | Oficial de Mojang | todas las *release* |
| **Velocity** | Proxy para redes | 3.x |
| **Personalizado** | Sube tu propio `.jar` (Forge, NeoForge, Spigot…) | — |

## ⚖️ Comparación

| | **Astro Hosting** | Pterodactyl | Hostings "gratis" online |
|---|:---:|:---:|:---:|
| Gratis y sin límites artificiales | ✅ | ✅ | ❌ colas, anuncios, apagado al salir |
| Instalación en 1 comando | ✅ | ❌ PHP, MySQL, Redis, Wings, Docker | — |
| Funciona en Windows / tu PC | ✅ | ❌ | — |
| Oculta tu IP sin abrir puertos | ✅ Astro Tunnel | ❌ | ✅ |
| Dominio + SRV automáticos | ✅ | ❌ | ⚠️ subdominio suyo |
| Tienda de plugins integrada | ✅ | ⚠️ con addons | ⚠️ |
| CLI completo | ✅ | ❌ | ❌ |
| Gestión de jugadores (OP/ban/whitelist) | ✅ | ⚠️ por consola | ⚠️ |
| Juegos distintos de Minecraft | ❌ (solo Minecraft) | ✅ | ❌ |
| Escala a muchos nodos | ⚠️ un nodo por instalación | ✅ | — |

## 🏗️ Arquitectura

```
bin/astro.js          CLI (comando "astro")
src/daemon.js         Daemon: API REST + WebSocket + panel + gestor de servidores
src/core/             Instancias, runtimes (nativo/Docker), descargas, Java, backups, cron,
                      plugins, jugadores, túnel (relay + agente), DNS de Cloudflare
src/web/              Servidor HTTP, router, seguridad, API
public/               Panel (SPA sin frameworks, ES modules)
scripts/              Instaladores Linux / Windows
```

Los datos viven en `/var/lib/astro` (instalación de sistema), `~/.astro-hosting` (usuario) o donde diga `ASTRO_HOME`.

## ❓ Preguntas frecuentes

<details><summary><b>¿Es realmente gratis?</b></summary>
Sí, es software libre (MIT). Pones tú el hardware: tu PC o un VPS. Sin cuotas, sin anuncios, sin límites de jugadores.
</details>

<details><summary><b>¿Necesito abrir puertos en mi router?</b></summary>
No si usas Astro Tunnel con un relay. Si prefieres abrir el puerto, puedes, pero tu IP será visible para los jugadores.
</details>

<details><summary><b>¿Dónde consigo un relay gratis?</b></summary>
El plan gratuito de Oracle Cloud (Always Free) o Google Cloud (e2-micro) sirven perfectamente. El relay apenas consume CPU. Ver <a href="docs/TUNNEL.md">docs/TUNNEL.md</a>.
</details>

<details><summary><b>¿Cuánta RAM necesito?</b></summary>
Astro usa unos 50 MB. Para Minecraft: 2 GB para pocos jugadores en Paper, 4–6 GB para un SMP mediano, 6–10 GB para modpacks.
</details>

<details><summary><b>¿Puedo darles acceso a mis amigos?</b></summary>
Sí: crea usuarios con límites (Administración → Usuarios) o invítalos como subusuarios de un servidor concreto (pestaña Acceso).
</details>

<details><summary><b>¿Sirve para Forge / NeoForge / modpacks?</b></summary>
Sí, con el tipo "Personalizado": sube tu <code>.jar</code> o el servidor del modpack con el gestor de archivos (se descomprime solo).
</details>

<details><summary><b>Olvidé la contraseña de admin</b></summary>
En la máquina del servidor: <code>sudo astro user passwd admin</code>. Si perdiste el 2FA: <code>sudo astro user reset-2fa admin</code>.
</details>

Más en **[docs/FAQ.md](docs/FAQ.md)** · Seguridad en **[SECURITY.md](SECURITY.md)**

## 🤝 Contribuir

¡Las PR son bienvenidas! Lee [CONTRIBUTING.md](CONTRIBUTING.md). Para desarrollar:

```bash
npm install
npm run dev     # daemon con datos en ./.astro-dev
npm test        # tests (auth, cron, túnel end-to-end, API…)
```

## ⭐ Apoya el proyecto

Si te sirve, **dale una estrella**, compártelo con tu comunidad de Minecraft y abre issues con ideas. Cada ⭐ ayuda a que aparezca en las recomendaciones de GitHub.

[![Star History Chart](https://api.star-history.com/svg?repos=AstroSoftwareMoon/Astro-Minecraft-Free-Hosting&type=Date)](https://star-history.com/#AstroSoftwareMoon/Astro-Minecraft-Free-Hosting&Date)

---

## 🇬🇧 English

**Astro Hosting** is a free, self-hosted Minecraft server hosting platform. Run it on your home PC or a VPS and get a modern **Pterodactyl-style web panel**, a full **CLI**, and **Astro Tunnel**, which keeps your home IP hidden from players.

**Highlights:** real-time console · file manager & editor · one-click plugin/mod store (Modrinth, Hangar, SpigotMC) · player management (OP/kick/ban/whitelist) · hot backups with rotation · cron schedules · custom domain with automatic Cloudflare DNS (incl. SRV) · multi-user with limits, per-server sub-users, 2FA and audit log · native or Docker isolation · Paper, Purpur, Folia, Fabric, Vanilla, Velocity or any custom jar · Spanish & English UI.

```bash
# Linux (VPS or PC)
curl -fsSL https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.sh | sudo bash
# Windows (PowerShell)
irm https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.ps1 | iex
# Docker
docker compose up -d
# Relay on a cheap VPS to hide your home IP
curl -fsSL https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.sh | sudo bash -s -- --relay
```

Open the panel URL printed by the installer and use the one-time **setup code** to create your admin account. Switch the language from the top bar (ES/EN).

## 📄 Licencia

[MIT](LICENSE) © Astro Software. Minecraft es una marca de Mojang Studios; este proyecto no está afiliado a Mojang ni a Microsoft. Al crear un servidor aceptas el [EULA de Minecraft](https://aka.ms/MinecraftEULA).
