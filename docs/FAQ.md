# Preguntas frecuentes

### ¿Es gratis de verdad?
Sí. Astro es software libre con licencia MIT. Tú pones la máquina (tu PC o un VPS); no hay cuotas, anuncios ni límites de jugadores.

### ¿En qué se diferencia de Aternos y similares?
Aquellos son servicios de terceros con colas, anuncios y servidores que se apagan cuando no hay nadie. Con Astro el servidor es tuyo, está encendido cuando quieres y tienes acceso completo a los archivos.

### ¿Y de Pterodactyl?
Pterodactyl es un panel genérico para muchos juegos que necesita PHP, MySQL, Redis, Docker y Wings. Astro está centrado en Minecraft, se instala en un comando, funciona también en Windows, incluye túnel para ocultar la IP, dominio automático, tienda de plugins y gestión de jugadores. A cambio solo gestiona Minecraft y un nodo por instalación.

### Mis amigos no pueden entrar
1. ¿El servidor está **En línea**? Mira la consola.
2. Si usas **túnel**: el estado debe ser *online* en la pestaña Red, y el VPS debe tener abiertos el puerto de control y los públicos en **su firewall y en el del proveedor**.
3. Sin túnel: tienes que abrir el puerto en el router (*port forwarding*) y en el firewall del sistema.
4. Si activaste **PROXY protocol**, actívalo también en el servidor (ver [TUNNEL.md](TUNNEL.md)).
5. Prueba la dirección exacta que muestra el panel.

### "Unsupported class file major version" o "requires Java 21"
La versión de Java no es la adecuada. Ejecuta `astro java` para ver las instaladas; en Linux, `sudo bash install.sh --java "21 17 8"` añade las que falten. Un administrador también puede fijar la versión o la ruta de Java de cada servidor en su pestaña *Ajustes*.

### El servidor se queda sin memoria / va lento
- Sube la RAM en *Ajustes* (o `astro set Survival memory 6144`).
- Usa **Paper** o **Purpur** en lugar de Vanilla.
- Reduce `view-distance` y `simulation-distance` en *Propiedades*.
- Pre-genera el mundo con un plugin como Chunky.

### ¿Dónde están los archivos?
- Linux (instalador): `/var/lib/astro/servers/<id>`
- Windows/macOS/usuario: `~/.astro-hosting/servers/<id>`
- Docker: volumen `astro-data` → `/data/servers/<id>`

### ¿Cómo hago backup de todo Astro?
Copia la carpeta de datos con Astro parado (`sudo systemctl stop astro`). Contiene la configuración, usuarios y servidores.

### ¿Puedo usar Forge, NeoForge o un modpack?
Sí: crea un servidor **Personalizado**, sube el `.zip` del servidor del modpack, descomprímelo desde el gestor de archivos y pon el nombre del jar en *Ajustes* (o `astro set <servidor> jar forge-server.jar`). Para instaladores de Forge, ejecuta el instalador una vez en local y sube el resultado.

### ¿Cómo cambio el puerto del panel?
Edita `panel.port` en `<datos>/config.json` y reinicia Astro (`sudo systemctl restart astro`), o vuelve a ejecutar el instalador con `--port 9090`.

### Olvidé mi contraseña / perdí el 2FA
En la máquina del servidor:
```bash
sudo astro user passwd admin
sudo astro user reset-2fa admin
```

### ¿Funciona en una Raspberry Pi?
Sí (ARM64). Una Pi 4/5 con 4–8 GB mueve un Paper para unos pocos amigos.

### ¿Envía Astro datos a algún sitio?
No hay telemetría. Astro solo se conecta a: las APIs de descarga (PaperMC, Purpur, Fabric, Mojang), las tiendas de plugins cuando buscas, Cloudflare si lo configuras y tu relay.
