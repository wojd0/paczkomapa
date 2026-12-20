FROM node:22-bookworm-slim AS build
RUN npm install -g pnpm@12.29.0
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/scrapers/package.json packages/scrapers/
COPY packages/exporters/package.json packages/exporters/
COPY packages/cli/package.json packages/cli/
COPY packages/web/package.json packages/web/

RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app

EXPOSE 3000
CMD ["node", "packages/cli/dist/index.js", "daemon", "--serve", "--host", "0.0.0.0", "--port", "3000", "--at", "22:30", "--tz", "Europe/Warsaw"]
