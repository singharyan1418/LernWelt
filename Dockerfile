# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

# Non-root runtime user for Cloud Run hardening
RUN addgroup -g 1001 -S nodejs && adduser -S lernwelt -u 1001 -G nodejs

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=builder --chown=lernwelt:nodejs /app/dist ./dist
COPY --from=builder --chown=lernwelt:nodejs /app/server.ts ./server.ts
COPY --from=builder --chown=lernwelt:nodejs /app/src ./src
COPY --from=builder --chown=lernwelt:nodejs /app/firebase-applet-config.json ./firebase-applet-config.json

USER lernwelt
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health/live || exit 1

CMD ["node", "--import", "tsx", "server.ts"]
