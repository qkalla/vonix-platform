#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  printf 'Run this setup script with sudo or as root.\n' >&2
  exit 1
fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

apt-get update
apt-get install -y ca-certificates curl gnupg openssl nginx certbot python3-certbot-nginx
apt-get install -y docker.io docker-compose-v2
systemctl enable --now docker
systemctl enable --now nginx

if [[ ! -f "$SCRIPT_DIR/.env" ]]; then
  read -r -p "Allowed browser origins (comma separated, e.g. https://app.example.com): " cors_origins
  read -r -p "Operations email for the Nominatim User-Agent: " geocoding_contact
  read -r -p "HTTPS OTP delivery endpoint URL: " otp_url
  read -r -s -p "OTP delivery token: " otp_token
  printf '\n'
  read -r -p "Infobip base URL (e.g. https://xxxx.api.infobip.com): " infobip_base_url
  read -r -s -p "Infobip API key: " infobip_api_key
  printf '\n'
  read -r -p "Infobip SMS sender [InfoSMS]: " infobip_sms_sender
  infobip_sms_sender="${infobip_sms_sender:-InfoSMS}"

  if [[ -z "$cors_origins" || ! "$geocoding_contact" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ || "$otp_url" != https://* || "$infobip_base_url" != https://* || ${#otp_token} -lt 16 || ${#infobip_api_key} -lt 20 || ${#infobip_sms_sender} -gt 11 ]]; then
    printf 'Valid CORS origins, operations email, HTTPS OTP and Infobip URLs, OTP token, Infobip API key, and sender (max 11 characters) are required.\n' >&2
    exit 1
  fi

  cat > "$SCRIPT_DIR/.env" <<EOF
POSTGRES_PASSWORD=$(openssl rand -hex 32)
REDIS_PASSWORD=$(openssl rand -hex 32)
NODE_ENV=production
HOST=0.0.0.0
PORT=4000
TRUST_PROXY=true
CORS_ORIGINS=$cors_origins
JWT_ACCESS_SECRET=$(openssl rand -hex 32)
ACCESS_TOKEN_TTL_SECONDS=900
REFRESH_TOKEN_TTL_SECONDS=2592000
REFRESH_COOKIE_NAME=vonix_refresh
COOKIE_SECURE=true
OSRM_ROUTING_BASE_URL=https://router.project-osrm.org
NOMINATIM_BASE_URL=https://nominatim.openstreetmap.org/reverse
NOMINATIM_USER_AGENT="Vonix/1.0 (contact: $geocoding_contact)"
OTP_DELIVERY_URL=$otp_url
OTP_DELIVERY_TOKEN=$otp_token
INFOBIP_BASE_URL=$infobip_base_url
INFOBIP_API_KEY=$infobip_api_key
INFOBIP_SMS_SENDER=$infobip_sms_sender
OTP_HASH_MEMORY_KIB=19456
OTP_HASH_TIME_COST=2
OTP_HASH_PARALLELISM=1
EOF
  chmod 600 "$SCRIPT_DIR/.env"
  unset otp_token infobip_api_key
fi

chmod 755 "$SCRIPT_DIR/deploy.sh" "$SCRIPT_DIR/manage.sh" "$SCRIPT_DIR/configure-tls.sh"
printf '\nDocker and Nginx are enabled at boot. Deploy with:\n  cd %s && ./deploy.sh\n' "$SCRIPT_DIR"
printf 'The API will restart automatically after host reboots (Docker restart: always).\n'
printf 'After deployment, configure DNS and TLS with:\n  %s/configure-tls.sh <api-domain> <certificate-email>\n' "$SCRIPT_DIR"
