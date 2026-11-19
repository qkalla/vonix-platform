#!/bin/sh
set -e

# Each sentinel monitors the same master; quorum=2 tolerates one sentinel loss.
SENTINEL_ID="${HOSTNAME##*-}"

cat > /tmp/sentinel.conf <<EOF
port 26379
daemonize no
sentinel monitor vonix-master redis-master 6379 ${SENTINEL_QUORUM:-2}
sentinel down-after-milliseconds vonix-master 5000
sentinel failover-timeout vonix-master 10000
sentinel parallel-syncs vonix-master 1
requirepass ${REDIS_PASSWORD}
sentinel auth-pass vonix-master ${REDIS_PASSWORD}
sentinel resolve-hostnames yes
EOF

exec redis-sentinel /tmp/sentinel.conf
