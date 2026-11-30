# Multi-stage production container for Orbito 3D (Express + WebSocket + Vite dist/)
FROM node:22-slim AS builder

WORKDIR /app

# Optional public server URL baked into client dist/ at build time
ARG VITE_SERVER_URL=""
ENV VITE_SERVER_URL=${VITE_SERVER_URL}

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY tsconfig.json vite.config.ts index.html firebase-applet-config.json ./
COPY public ./public
COPY src ./src
COPY server.ts ./

RUN npm run lint && npm run build

FROM node:22-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY package.json ./
# Install dependencies including tsx so `npm start` executes server.ts cleanly
RUN npm install --no-audit --no-fund && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src/game ./src/game
COPY --from=builder /app/src/network/roomTypes.ts ./src/network/roomTypes.ts

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
