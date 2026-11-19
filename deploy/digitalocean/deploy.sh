#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [[ ! -f .env ]]; then
  printf 'Missing %s/.env. Run setup.sh first.\n' "$SCRIPT_DIR" >&2
  exit 1
fi

docker compose config --quiet
docker compose build api
docker compose run --rm api npm run db:deploy
docker compose up -d
docker compose ps
printf '\nAPI health: '
curl --fail --silent --show-error http://127.0.0.1:4000/health
printf '\n'
