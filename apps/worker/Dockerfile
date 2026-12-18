# The Vercel queue daemon and Compose build with the repository as context.
FROM node:22-bookworm-slim AS deps
WORKDIR /src
RUN npm install -g pnpm@10.34.5
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/worker/package.json apps/worker/
RUN pnpm --filter @flowpilot/worker install --prod --frozen-lockfile \
    && pnpm --filter @flowpilot/worker deploy --legacy --prod /runtime

FROM node:22-bookworm-slim AS base
WORKDIR /app
COPY --from=deps /runtime/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY packages/contracts ./packages/contracts
COPY packages/engine ./packages/engine
COPY packages/db/src ./packages/db/src
COPY apps/worker/*.ts apps/worker/package.json ./apps/worker/
USER node

FROM base AS queue
CMD ["node", "--import", "tsx", "apps/worker/index.ts", "--queue-only"]

# Default target preserves the combined local worker and webhook server.
FROM base AS standalone
CMD ["node", "--import", "tsx", "apps/worker/index.ts"]
