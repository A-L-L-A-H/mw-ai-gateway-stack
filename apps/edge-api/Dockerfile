FROM oven/bun:1.4.5-alpine

WORKDIR /app
COPY package.json bun.lock tsconfig.base.json ./
COPY packages/calo-core/package.json ./packages/calo-core/package.json
COPY packages/calo-core/tsconfig.json ./packages/calo-core/tsconfig.json
COPY packages/calo-core/src ./packages/calo-core/src
COPY apps/edge-api/package.json ./apps/edge-api/package.json
COPY apps/edge-api/tsconfig.json ./apps/edge-api/tsconfig.json
COPY apps/edge-api/src ./apps/edge-api/src

RUN bun install --frozen-lockfile && mkdir -p /app/data && chown -R bun:bun /app
USER bun
ENV NODE_ENV=production PORT=4000 DB_PATH=/app/data/calo.db

EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=10s \
  CMD bun -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["bun", "run", "apps/edge-api/src/server.ts"]
