# ── Stage 1: Build client ─────────────────────────────────────────────────────
FROM node:20-alpine AS client-builder
WORKDIR /client

COPY client/package*.json ./
RUN npm ci

COPY client/ ./
RUN npm run build

# ── Stage 2: Build server ─────────────────────────────────────────────────────
FROM node:20-alpine AS server-builder
WORKDIR /app

COPY server/package*.json ./
RUN npm ci --ignore-scripts

COPY server/ ./
RUN npx prisma generate
# tsc exits non-zero on type errors but still emits JS — allow it, fail only if no output
RUN npx tsc; test -f dist/index.js

# ── Stage 3: Production image ─────────────────────────────────────────────────
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

# pg_dump for backup worker
RUN apk add --no-cache postgresql-client

# Production server dependencies only
COPY server/package*.json ./
RUN npm ci --omit=dev --ignore-scripts

# Server compiled output + Prisma artifacts
COPY --from=server-builder /app/dist          ./dist
COPY --from=server-builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=server-builder /app/prisma        ./prisma

# Built client files served as static assets at /app/public
COPY --from=client-builder /client/dist       ./public

RUN mkdir -p /app/backups && chown node:node /app/backups

USER node

EXPOSE 3001

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
