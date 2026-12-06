# Astro Hosting — imagen con panel + Java 21, 17 y 8 listos para cualquier versión de Minecraft.
FROM eclipse-temurin:17-jre AS java17
FROM eclipse-temurin:8-jre AS java8
FROM eclipse-temurin:21-jre

ENV NODE_MAJOR=22 \
    ASTRO_HOME=/data \
    NODE_ENV=production

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates gnupg tar tini \
 && curl -fsSL https://deb.nodesource.com/setup_${NODE_MAJOR}.x | bash - \
 && apt-get install -y --no-install-recommends nodejs \
 && rm -rf /var/lib/apt/lists/*

COPY --from=java17 /opt/java/openjdk /opt/java/temurin-17
COPY --from=java8 /opt/java/openjdk /opt/java/temurin-8

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .
RUN chmod +x bin/astro.js && ln -s /app/bin/astro.js /usr/local/bin/astro \
 && useradd --system --uid 1500 --home-dir /data astro && mkdir -p /data && chown astro:astro /data

USER astro
VOLUME ["/data"]
# 8080 = panel · 25565-25575 = servidores de Minecraft · 7000 = relay integrado (opcional)
EXPOSE 8080 25565-25575 7000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD curl -fsS http://127.0.0.1:8080/api/status || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "/app/bin/astro.js", "start"]
