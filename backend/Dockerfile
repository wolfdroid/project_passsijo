# BIONS backend image: the API and the worker (developer guide 19.1).
#
# Build from the REPOSITORY ROOT (the root .dockerignore lets in only what the image needs):
#   docker build -f backend/Dockerfile -t bions-backend:local .
# Run the API:     docker run ... bions-backend:local            (node src/server.js)
# Run the worker:  docker run ... bions-backend:local src/worker.js
# Check the image: docker run --rm bions-backend:local src/selfCheck.js
#
# Settings and secrets come from the environment at run time (never build arguments).
# Files (FILE_STORAGE_DIR, default /app/var/files) need a mounted volume: the container's own
# filesystem is not durable.

# Node 24.21.0 on Debian bookworm (slim), pinned by digest. Change both together after testing.
ARG NODE_IMAGE=node:24.21.0-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20

FROM ${NODE_IMAGE} AS dependencies
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
# Production packages only. Install scripts are skipped: bcrypt ships prebuilt binaries for
# linux-x64 and linux-arm64 (loaded at run time), and oracledb runs in Thin mode (no Instant Client).
# So the image needs no compiler. src/selfCheck.js proves both load.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

FROM ${NODE_IMAGE} AS runtime
ARG VCS_REF=unknown
LABEL org.opencontainers.image.title="bions-backend" \
      org.opencontainers.image.description="BIONS paper-trading API and worker (simulated money only)" \
      org.opencontainers.image.source="https://github.com/wolfdroid/project_passsijo" \
      org.opencontainers.image.revision="${VCS_REF}"
ENV NODE_ENV=production \
    TZ=UTC
WORKDIR /app
# The code belongs to root and is read-only for the process; only var/ is writable.
COPY --from=dependencies /app/node_modules ./node_modules
COPY backend/package.json ./package.json
COPY backend/src ./src
COPY backend/education-content ./education-content
COPY backend/docs/openapi.yaml ./docs/openapi.yaml
RUN mkdir -p var/files && chown -R node:node var
USER node
# 3000: the API. 3101: the worker's health port (keep it on a private network).
EXPOSE 3000 3101
ENTRYPOINT ["node"]
CMD ["src/server.js"]
