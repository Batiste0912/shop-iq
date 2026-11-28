# Multi-stage Dockerfile pour Boston Project (LocalPilot AI)
FROM node:24-alpine AS base
WORKDIR /app

# Dépendances système minimales
RUN apk add --no-cache tzdata

FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_URL=/app/data/boston.db

# Copie des fichiers applicatifs
COPY package.json .env.example ./
COPY src/ ./src/
COPY index.html app.html auth.html README.md ./
COPY public/ ./public/

# Création du dossier data pour le montage persistant SQLite
RUN mkdir -p /app/data && chown -R node:node /app

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/api/health || exit 1

CMD ["node", "--experimental-strip-types", "src/api/server.ts"]
