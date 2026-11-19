FROM node:22-bookworm-slim

ENV HOST=0.0.0.0
ENV PORT=4000

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install all deps (including devDependencies — the prisma CLI is required for
# `prisma generate` at build time and `prisma migrate deploy` on boot).
COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
RUN npm run db:generate

COPY src ./src
COPY tsconfig.json ./
RUN npm run build

ENV NODE_ENV=production

USER node
EXPOSE 4000
# Apply pending migrations, then start the API. Render free tier has no
# release phase, so migrations run on container start (idempotent).
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
