# Usa tu propio dominio

Que tus jugadores entren con `play.tuserver.com` en lugar de una IP.

## Qué registros hacen falta

| Caso | Registros |
|---|---|
| Destino es una **IP** (tu VPS o el relay) | `A play → 203.0.113.10` (o `AAAA` si es IPv6) |
| Destino es un **nombre** (ej. un DDNS) | `CNAME play → micasa.ddns.net` |
| El puerto **no es 25565** | Además `SRV _minecraft._tcp.play → 0 5 <puerto> play.tuserver.com` |

Con el registro SRV los jugadores escriben solo `play.tuserver.com`, sin `:puerto`.

> Si usas **Astro Tunnel**, el destino es la **IP del relay**, nunca la de tu casa.

## Automático con Cloudflare

1. Tu dominio debe usar los DNS de Cloudflare (plan gratis).
2. Crea un token en <https://dash.cloudflare.com/profile/api-tokens> → *Create Token* → plantilla **Edit zone DNS** → limita a tu zona.
3. Guárdalo en **Administración → Ajustes → Cloudflare** (o `astro setup`).
4. En el servidor → **Red → Dominio**: escribe `play.tuserver.com`, elige *Proveedor DNS: Cloudflare — automático* y pulsa *Configurar dominio*.

Astro crea/actualiza los registros con el **proxy desactivado** (nube gris): Cloudflare no puede hacer proxy de Minecraft en planes normales.

```bash
astro domain Survival play.tuserver.com --cloudflare                 # destino automático
astro domain Survival play.tuserver.com --cloudflare --target 203.0.113.10
```

Al quitar el dominio desde el panel, Astro borra los registros que creó.

## Manual (cualquier proveedor)

Sin token de Cloudflare, el panel te muestra una tabla con los registros exactos (tipo, nombre, valor) para copiarlos en tu proveedor (Namecheap, GoDaddy, OVH, DonDominio…). Los cambios DNS tardan de minutos a unas horas en propagarse.

## Dominio para el panel (HTTPS)

Para el panel web usa otro subdominio, ej. `panel.tuserver.com`:

```bash
curl -fsSL https://raw.githubusercontent.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/HEAD/scripts/install.sh | sudo bash -s -- --domain panel.tuserver.com
```

Crea un registro `A panel → IP del servidor` (aquí sí puedes activar la nube naranja de Cloudflare). Caddy obtiene el certificado de Let's Encrypt automáticamente.

¿Tienes ya Nginx? Proxy inverso a `127.0.0.1:8080` con soporte de WebSocket:

```nginx
location / {
  proxy_pass http://127.0.0.1:8080;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
```

Y activa *Detrás de un proxy (Caddy, Nginx, Cloudflare)* en **Administración → Ajustes** para que Astro vea las IP reales en la auditoría y el rate-limit.
