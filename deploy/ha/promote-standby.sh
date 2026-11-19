#!/bin/bash
# Promote postgres-standby to primary after postgres-primary failure.
# Usage:  POSTGRES_USER=vonix ./promote-standby.sh
# Then repoint PgBouncer DB_HOST (or restart pgbouncer) at postgres-standby.
set -euo pipefail
cd "$(dirname "$0")"
USER="${POSTGRES_USER:-vonix}"
docker compose -f docker-compose.ha.yml exec -T postgres-standby \
  psql -U "$USER" -d postgres -c "SELECT pg_promote();"
