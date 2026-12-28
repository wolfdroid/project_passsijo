#!/usr/bin/env bash
# Builds the image and the web pages from the files in /opt/bions, and starts them. Also for a new version.
# Any words after release.sh name the parts to start; none means all of them. docs/runbooks/vps-server.md
set -euo pipefail
cd "$(dirname "$0")/../.."
settings=/etc/bions/release.env
# Files that differ from the commit say so in the name.
commit=$(git describe --always --dirty --abbrev=40 --exclude='*')

docker build --quiet -f backend/Dockerfile --build-arg VCS_REF="$commit" -t "bions-backend:$commit" .
sed -i "s|^BIONS_IMAGE=.*|BIONS_IMAGE=bions-backend:$commit|" "$settings"
set -a; . "$settings"; set +a

# The web shows the assistant only when the server has a key for it (set-keys.sh).
assistant=$(grep -q '^GEMINI_API_KEY=.' "$BIONS_RUN_DIR/app.env" && echo true || echo false)

# The same Node as the image. Earlier files stay in the folder, so open tabs keep working.
node_image=$(sed -n 's/^ARG NODE_IMAGE=//p' backend/Dockerfile)
docker build --quiet -f - --output "type=local,dest=$BIONS_DATA_DIR/web" frontend <<DOCKERFILE
FROM $node_image AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN VITE_ENABLE_AI=$assistant npm run build:aws
FROM scratch
COPY --from=build /web/dist/ /
DOCKERFILE

docker compose up -d --wait "$@"
