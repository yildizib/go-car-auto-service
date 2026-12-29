# Single public entry point: Caddy serving both PWA bundles and proxying /api/.
# Build context: repository root.
FROM node:26-alpine AS build
RUN npm install --global pnpm@11.20.0
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter "@ge/staff..." --filter "@ge/admin..." \
 && pnpm --filter "@ge/staff..." --filter "@ge/admin..." run build

FROM caddy:2-alpine
COPY infra/caddy/ /etc/caddy/
COPY --from=build /repo/apps/staff/dist /srv/staff
COPY --from=build /repo/apps/admin/dist /srv/admin
