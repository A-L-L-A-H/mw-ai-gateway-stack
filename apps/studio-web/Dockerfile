FROM oven/bun:1.4.5-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY tsconfig.base.json ./
COPY packages/calo-core ./packages/calo-core
COPY apps/studio-web ./apps/studio-web
ARG VITE_DEV_SANDBOX=false
ENV VITE_DEV_SANDBOX=$VITE_DEV_SANDBOX
RUN bun install --frozen-lockfile && cd apps/studio-web && bunx vite build

FROM nginx:alpine
COPY apps/studio-web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/studio-web/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
