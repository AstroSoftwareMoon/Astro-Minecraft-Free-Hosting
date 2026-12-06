# CLI — `astro`

Todo lo que hace el panel se puede hacer desde la terminal. El CLI habla con el daemon local automáticamente (token en `<datos>/cli.token`, solo legible por su dueño) o con un panel remoto mediante una API key.

![CLI](../assets/screenshots/cli.png)

## Referencia

```text

Daemon
  astro start [--no-panel] [--port 8080]     Inicia Astro (panel web + API). --no-panel = solo terminal
  astro setup                                 Asistente de configuración inicial
  astro status                                Estado del host y de todos los servidores
  astro doctor                                Diagnóstico (Java, Docker, puertos, disco)
  astro service install|uninstall             Arranque automático con systemd (Linux)

Servidores
  astro ls                                    Lista los servidores
  astro create <nombre> [--software paper] [--version 1.21.4] [--memory 2048] [--port 25565] --accept-eula
  astro versions <software>                   Versiones disponibles (paper, purpur, folia, fabric, vanilla, velocity)
  astro start|stop|restart|kill <servidor>    Control de energía
  astro console <servidor>                    Consola en vivo (Ctrl+C para salir sin apagar)
  astro cmd <servidor> <comando...>           Envía un comando ("say hola", "op Steve")
  astro logs <servidor> [-n 100]              Últimas líneas de la consola
  astro info <servidor>                       Detalles, recursos y red
  astro set <servidor> <clave> <valor>        Cambia memory, port, name, version, autoStart, autoRestart, jvmArgs
  astro props <servidor> [clave] [valor]      Lee/edita server.properties
  astro delete <servidor>                     Borra el servidor (pide confirmación)

Jugadores y plugins
  astro players <servidor>                    Online, OPs, whitelist, baneados
  astro player <servidor> op|deop|kick|ban|pardon|whitelist-add|whitelist-remove <jugador>
  astro plugins <servidor>                    Plugins/mods instalados
  astro plugins search <servidor> <texto> [--source modrinth|hangar|spigot]
  astro plugins install <servidor> <id> [--source modrinth]

Backups y tareas
  astro backup <servidor> [create|list|restore <archivo>|delete <archivo>]
  astro schedule <servidor> [list|add "<cron>" <acción> [payload]|del <id>]
       acciones: restart, start, stop, backup, command, broadcast   ej: astro schedule survival add "0 4 * * *" restart

Red: oculta tu IP y usa tu dominio
  astro relay [--token X] [--control-port 7000] [--ports 25565-25665]   Ejecuta un relay (en tu VPS)
  astro tunnel <servidor> <host:7000> <token> [--remote-port N] [--proxy-protocol]
  astro tunnel <servidor> off
  astro domain <servidor> <play.midominio.com> [--cloudflare] [--target IP]

Usuarios y acceso remoto
  astro user list | add <usuario> [--admin] | passwd <usuario> | del <usuario>
  astro login <https://panel.ejemplo.com>     Controla un panel remoto con una API key
  astro logout
  astro java                                  Javas detectados
  astro version

```

Un `<servidor>` puede ser su **nombre**, su **ID** o el principio del ID.

## Ejemplos

### Crear y arrancar un servidor

```bash
astro versions paper                         # versiones disponibles
astro create Survival --software paper --version 1.21.4 --memory 4096 --accept-eula
astro start Survival
astro console Survival                       # Ctrl+C sale sin apagar el servidor
```

### Comandos y registros

```bash
astro cmd Survival say Reinicio en 5 minutos
astro logs Survival -n 200
astro props Survival max-players 50
astro set Survival memory 6144
astro restart Survival
```

### Plugins y mods

```bash
astro plugins search Survival essentials --source hangar
astro plugins install Survival EssentialsX --source hangar
astro plugins install Survival luckperms              # Modrinth por defecto
astro plugins Survival                                # instalados
```

### Jugadores

```bash
astro players Survival
astro player Survival op Steve
astro player Survival whitelist-add Alex
astro player Survival ban Griefer123
```

### Backups y tareas

```bash
astro backup Survival create
astro backup Survival list
astro backup Survival restore 2025-01-01T04-00-00.tar.gz
astro schedule Survival add "0 4 * * *" restart
astro schedule Survival add "*/30 * * * *" broadcast "¡Vota por el servidor!"
astro schedule Survival add "0 */6 * * *" backup
```

### Red

```bash
astro relay                                   # en el VPS
astro tunnel Survival 203.0.113.10:7000 TOKEN --proxy-protocol
astro domain Survival play.tuserver.com --cloudflare
```

### Usuarios

```bash
astro user add alex
astro user add maria --admin
astro user passwd alex
astro user reset-2fa alex
```

## Controlar un panel remoto

1. En el panel: **Mi cuenta → API keys → Nueva**.
2. En cualquier terminal:

```bash
astro login https://panel.tuserver.com        # pega la API key
astro ls
astro logout
```

O sin guardar nada: `ASTRO_URL=https://panel.tuserver.com ASTRO_TOKEN=astro_xxx astro ls`.

## Sin panel web

```bash
astro start --no-panel
```

Arranca solo el daemon (servidores, túneles, tareas) y la API local para el CLI. En Linux, con el instalador: `--no-panel`.

## Salida y códigos de error

Los comandos devuelven código `0` si todo fue bien y `1` si hubo error, así que puedes usarlos en scripts:

```bash
astro start Survival || echo "No arrancó"
```
