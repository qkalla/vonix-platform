#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  printf 'Run this script with sudo or as root.\n' >&2
  exit 1
fi
if [[ "$#" -ne 2 ]]; then
  printf 'Usage: %s <api-domain> <certificate-email>\n' "$0" >&2
  exit 2
fi

domain="$1"
email="$2"
if [[ ! "$domain" =~ ^[A-Za-z0-9.-]+$ || ! "$email" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]]; then
  printf 'Provide a valid DNS hostname and certificate email.\n' >&2
  exit 2
fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
site_file="/etc/nginx/sites-available/vonix-api"
enabled_file="/etc/nginx/sites-enabled/vonix-api"

sed "s/__API_DOMAIN__/$domain/g" "$SCRIPT_DIR/nginx/vonix-api.conf.template" > "$site_file"
ln -sfn "$site_file" "$enabled_file"
nginx -t
systemctl reload nginx
certbot --nginx --non-interactive --agree-tos --redirect \
  --email "$email" -d "$domain"
systemctl enable --now certbot.timer
printf 'TLS configured for %s. Check https://%s/health\n' "$domain" "$domain"
