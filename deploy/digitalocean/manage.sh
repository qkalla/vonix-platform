#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

command="${1:-status}"
case "$command" in
  up)
    docker compose up -d
    ;;
  down)
    docker compose down
    ;;
  restart)
    docker compose restart api
    ;;
  logs)
    docker compose logs --tail=200 -f api
    ;;
  status)
    docker compose ps
    ;;
  health)
    curl --fail --silent --show-error http://127.0.0.1:4000/health
    printf '\n'
    ;;
  *)
    printf 'Usage: %s {up|down|restart|logs|status|health}\n' "$0" >&2
    exit 2
    ;;
esac
