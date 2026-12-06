# Build context is the repository root so the admin-web portal can be served
# by the API at the same origin (backend resolves ../../admin-web).
FROM node:22-bookworm-slim

ENV HOST=0.0.0.0
ENV PORT=4000

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app/backend

# Install all deps (including devDependencies — the prisma CLI is required for
# `prisma generate` at build time and `prisma migrate deploy` on boot).
COPY backend/package.json backend/package-lock.json backend/.npmrc ./
# Skip the onnxruntime CUDA EP download (404s upstream); CPU inference only.
ENV npm_config_onnxruntime_node_install_cuda=skip
RUN npm ci

COPY backend/prisma ./prisma
COPY backend/prisma.config.ts ./
RUN npm run db:generate

COPY backend/src ./src
COPY backend/tsconfig.json ./
RUN npm run build

# Served same-origin by adminPortal/partnerWeb routes.
COPY admin-web /app/admin-web

ENV NODE_ENV=production

USER node
EXPOSE 4000
# Apply pending migrations, then start the API. Render free tier has no
# release phase, so migrations run on container start (idempotent).
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
