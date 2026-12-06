# Astro Tunnel — juega sin exponer tu IP

## El problema

Para que tus amigos entren a un servidor alojado en casa normalmente hay que **abrir el puerto 25565** del router y darles **tu IP pública**. Con ella cualquiera puede:

- Lanzarte un **ataque DDoS** y dejar sin Internet a toda tu casa.
- Saber tu ubicación aproximada y tu proveedor.
- Escanear tu red buscando otros servicios abiertos.

## La solución

```
                       Internet                                  Tu casa
 ┌──────────┐        ┌───────────────────────┐            ┌──────────────────────────┐
 │ Jugador  │──TCP──▶│  Astro Relay (VPS)    │◀═══════════│  Astro + servidor MC      │
 │          │        │  play.tuserver.com    │  túnel     │  (sin puertos abiertos)   │
 └──────────┘        │  :25565               │  saliente  │  127.0.0.1:25565          │
                     └───────────────────────┘            └──────────────────────────┘
```

1. Tu PC abre una **conexión saliente** al relay y se autentica con un token (HMAC challenge-response, el token nunca viaja).
2. El relay escucha el puerto público (ej. 25565).
3. Cuando entra un jugador, el relay avisa a tu PC, que abre otra conexión saliente y une ambas.

Tu router no tiene nada abierto. Los jugadores solo conocen la IP del relay.

## Paso 1 — Consigue un relay

Cualquier VPS con IP pública sirve; el relay apenas usa CPU ni RAM (≈ 30 MB).

| Opción | Precio |
|---|---|
| Oracle Cloud *Always Free* (ARM o AMD) | Gratis |
| Google Cloud e2-micro (free tier en EE. UU.) | Gratis |
| Cualquier VPS de 1–5 €/mes | Barato |
| Tu propio Astro en un VPS (relay integrado) | — |

> El tráfico del juego pasa por el relay: elige uno cerca de tus jugadores para tener buen ping.

## Paso 2 — Instala el relay en el VPS

```bash
curl -fsSL https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.sh | sudo bash -s -- --relay
```

Te mostrará el **token** y el comando para conectar. Abre en el firewall del proveedor (Oracle/Google tienen el suyo propio además de `ufw`):

- TCP **7000** (control)
- TCP **25565-25665** (puertos públicos para tus servidores)

Sin instalador: `astro relay --control-port 7000 --ports 25565-25665` (guarda el token en `<datos>/relay.json`).

### Relay integrado en un Astro que ya está en un VPS

Si ya tienes Astro en un VPS, ve a **Administración → Ajustes → Este nodo como relay** y pulsa *Activar relay integrado* (con *Ver token del relay* obtienes el token).

En el Astro de casa puedes guardar esa dirección y token en **Ajustes → Relay por defecto**: así cualquier servidor activa el túnel con un clic.

## Paso 3 — Conecta tu servidor

**Panel:** servidor → **Red** → *Túnel Astro* → relay `IP-del-VPS:7000`, token, puerto público → Guardar.

**Terminal:**

```bash
astro tunnel Survival 203.0.113.10:7000 EL_TOKEN --remote-port 25565
astro tunnel Survival            # estado
astro tunnel Survival off        # desactivar
```

Ahora los jugadores entran por `203.0.113.10:25565` o, mejor, por tu dominio (ver [DOMAIN.md](DOMAIN.md)) apuntando a la IP del relay.

## La IP real de los jugadores (PROXY protocol)

Por defecto tu servidor verá a todos los jugadores como `127.0.0.1`, porque las conexiones llegan desde el túnel. Eso rompe los baneos por IP y algunos anti-bots.

Activa **PROXY protocol** en el túnel (`--proxy-protocol` o el interruptor del panel) y Astro antepondrá a cada conexión una cabecera **PROXY v2** con la IP real. Después configura tu servidor para aceptarla:

| Software | Configuración |
|---|---|
| Paper / Purpur / Folia | `config/paper-global.yml` → `proxies.proxy-protocol: true` |
| Velocity | `velocity.toml` → `haproxy-protocol = true` |
| Fabric | mod *HAProxy Detector* o similar |
| Vanilla | ❌ no lo soporta: deja PROXY protocol desactivado |

> ⚠️ Si activas PROXY protocol en el túnel pero no en el servidor, los jugadores no podrán entrar (y al revés).

## Seguridad

- Usa un token largo (el relay genera 32 caracteres aleatorios). Cámbialo con `astro relay --token NUEVO`.
- El relay **solo** abre los puertos de su lista (`--ports`) y rechaza tokens inválidos.
- Un mismo puerto solo puede tenerlo un túnel; si se reconecta, el anterior se cierra.
- El tráfico de Minecraft no va cifrado de extremo a extremo (tampoco sin túnel); el login de Minecraft sí lo está en modo online.

## Alternativas

Astro funciona igual con otras soluciones si ya las usas: desactiva el túnel y apúntalas a `127.0.0.1:<puerto>`.

| | Ventajas | Inconvenientes |
|---|---|---|
| **Astro Tunnel** | Integrado, tu propio relay, IP real con PROXY v2 | Necesitas un VPS |
| **playit.gg** | No necesitas VPS | Dependes de un tercero; dirección suya (o de pago) |
| **Cloudflare Spectrum** | Protección DDoS enorme | Minecraft solo en planes de empresa |
| **WireGuard + iptables** | Máximo control | Configuración manual |
| **Abrir puertos** | Sencillo | Expones tu IP |
