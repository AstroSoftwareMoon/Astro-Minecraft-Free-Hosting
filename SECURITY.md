# Seguridad

## Reportar una vulnerabilidad

**No abras un issue público.** Usa [GitHub Security Advisories](https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting/security/advisories/new) para reportarla en privado. Respondemos lo antes posible y te daremos crédito en la corrección si quieres.

## Versiones soportadas

Solo la última versión publicada recibe parches de seguridad.

## Medidas de seguridad de Astro

- Contraseñas con **scrypt** y sal aleatoria; comparación en tiempo constante.
- Sesiones firmadas con HMAC en cookies `HttpOnly` + `SameSite=Strict`; se invalidan al cambiar la contraseña.
- **2FA TOTP** (RFC 6238) opcional por usuario.
- Protección **CSRF** (cabecera obligatoria + comprobación de origen) y **CSP** estricta.
- **Rate limiting** en login, setup y 2FA.
- Código de configuración inicial de un solo uso: nadie puede reclamar un panel recién instalado sin acceso a la máquina.
- API keys guardadas como hash SHA-256; token local del CLI con permisos `0600`.
- Gestor de archivos protegido contra *path traversal* y symlinks fuera del servidor.
- Runtime Docker con `--cap-drop ALL`, `no-new-privileges`, límites de memoria, CPU y procesos.
- Servicio systemd con usuario sin privilegios, `NoNewPrivileges`, `ProtectSystem`.
- Túnel autenticado por HMAC challenge-response (el token no viaja por la red).
- Registro de auditoría de todas las acciones administrativas.

## Recomendaciones

1. Sirve el panel por **HTTPS** (`--domain`) o limítalo a tu red local.
2. Activa **2FA** en las cuentas de administrador.
3. Usa **Astro Tunnel** en lugar de abrir puertos en tu casa.
4. En VPS compartidos con otros usuarios, usa el runtime **Docker**.
5. Mantén Astro actualizado (vuelve a ejecutar el instalador).
