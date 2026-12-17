# syntax=docker/dockerfile:1
# Orgroot Server image. Build from the repo root:
#   docker build -f apps/server/Dockerfile -t orgroot/server .

FROM node:22.24.0-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1
RUN corepack enable pnpm
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY packages/doctor/package.json packages/doctor/
RUN pnpm install --frozen-lockfile --filter @orgroot/server...
COPY apps/server apps/server
COPY packages/doctor packages/doctor
COPY rules rules
# "..." also builds @orgroot/doctor, whose report type and secret patterns the server imports.
RUN pnpm --filter @orgroot/server... build

FROM node:22.24.0-slim AS run
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# The server only needs node. The package managers in the base image bring known vulnerabilities.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
# Owned by root, so the server, which runs as node, can't change its own code.
# Standalone output keeps the monorepo layout: the server lives in apps/server.
COPY --from=build /repo/apps/server/.next/standalone ./
COPY --from=build /repo/apps/server/.next/static ./apps/server/.next/static
COPY --from=build /repo/apps/server/public ./apps/server/public
COPY --from=build /repo/apps/server/db ./apps/server/db
WORKDIR /app/apps/server
USER node
EXPOSE 3000
# Startup runs the required checks and applies db/migrations before serving (instrumentation.ts).
# If a check fails the server still starts and serves only the configuration error page.
CMD ["node", "server.js"]
