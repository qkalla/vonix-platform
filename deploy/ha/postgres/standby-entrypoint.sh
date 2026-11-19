#!/bin/bash
set -e

DATA=/var/lib/postgresql/data

if [ ! -s "$DATA/PG_VERSION" ]; then
  echo "postgres-standby: taking base backup from postgres-primary..."
  until pg_isready -h postgres-primary -U "$PGUSER" -d postgres >/dev/null 2>&1; do
    sleep 2
  done
  PGPASSWORD="$REPLICATION_PASSWORD" pg_basebackup \
    -h postgres-primary -p 5432 -U replicator \
    -D "$DATA" -Fp -Xs -P -S standby_slot -R \
    -c "primary_conninfo=host=postgres-primary port=5432 user=replicator password=${REPLICATION_PASSWORD}"
  # pg_basebackup -R already writes standby.signal + primary_conninfo.
fi

exec docker-entrypoint.sh postgres \
  -c hot_standby=on \
  -c statement_timeout=15000 \
  -c idle_in_transaction_session_timeout=30000
