# Imagen del dashboard web de Ductobot: build de Vite + Caddy (igual que el web/ de TelemetryStack).
# La levanta reto/rasp/docker-compose.yml (servicio "web", puerto 8088). node:24-alpine y
# caddy:2.10.2-alpine tienen variante arm64, así que se construye directo en la Raspberry Pi 5.
#
#   docker build -t ductobot-web:local .
#   docker run -p 8088:80 -e INFLUX_URL=... -e INFLUX_READ_TOKEN=... -e INFLUX_ORG=... ductobot-web:local

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM caddy:2.10.2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
ENV PORT=80
EXPOSE 80
