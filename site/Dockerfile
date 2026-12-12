FROM node:22-alpine AS blog
WORKDIR /blog
COPY blog/package.json blog/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM caddy:2-alpine
RUN apk add --no-cache nodejs
COPY Caddyfile /etc/caddy/Caddyfile
COPY public /srv
COPY --from=blog /blog/node_modules /blog/node_modules
COPY blog/server.mjs blog/template.html blog/package.json /blog/
# The blog server runs beside Caddy; Caddy proxies /blog and /sitemap.xml to it.
CMD ["sh", "-c", "node /blog/server.mjs & exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile"]
