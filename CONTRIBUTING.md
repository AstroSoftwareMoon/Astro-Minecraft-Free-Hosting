# Contribuir a Astro Hosting

¡Gracias por querer ayudar! Toda contribución cuenta: código, traducciones, documentación, reportes de errores o ideas.

## Entorno de desarrollo

```bash
git clone https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting.git
cd Astro-Minecraft-Free-Hosting
npm install
npm run dev        # daemon + panel en http://localhost:8080 con datos en ./.astro-dev
```

El panel no tiene paso de compilación: edita `public/` y recarga el navegador.

## Estructura

| Carpeta | Contenido |
|---|---|
| `src/core/` | Lógica: instancias, runtimes, descargas, túnel, DNS, plugins, backups, cron |
| `src/web/` | HTTP, router, API REST, seguridad |
| `src/cli/` | Comando `astro` |
| `public/` | Panel web (ES modules, sin frameworks) |
| `test/` | Tests con `node:test` |
| `scripts/` | Instaladores |

## Normas

- **Sin dependencias nuevas** salvo que sea imprescindible: Astro debe seguir siendo ligero (hoy solo usa `ws`).
- Todo texto de interfaz pasa por `t('…')` en español; añade la traducción en `public/js/i18n.js`.
- Escapa siempre el HTML con la plantilla `html\`…\`` de `public/js/ui.js`.
- Las rutas de archivos de usuario pasan por `safeResolve()`.
- Añade tests para la lógica nueva y ejecuta `npm test && npm run lint` antes de abrir la PR.
- Commits claros y en presente: `Añade búsqueda en CurseForge`, `Corrige reconexión del túnel`.

## Ideas por las que empezar

- Nuevas fuentes de plugins/mods (CurseForge, Polymart)
- Más idiomas (portugués, francés…)
- Instalador de Forge/NeoForge
- Plantillas de modpacks
- Métricas históricas (gráficas de 24 h)

Al contribuir aceptas que tu código se publique bajo la licencia [MIT](LICENSE) y seguir el [código de conducta](CODE_OF_CONDUCT.md).
