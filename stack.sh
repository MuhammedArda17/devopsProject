#!/usr/bin/env bash
# Gebruik: ./stack.sh build | up | down | ps | pull | config
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

# Volgorde telt: traefik maakt het proxy-netwerk, authelia levert de middleware
SERVICES=(traefik authelia info uptime-kuma vaultwarden vikunja predictor)
ACTION="${1:-up}"

# PROD=true in de .env in de root betekent: Let's Encrypt (VPS)
PROD=false
if [ -f "$ROOT/.env" ] && grep -q '^PROD=true' "$ROOT/.env"; then PROD=true; fi

# Voert docker compose uit in een map, met de .env van de root (BASE_DOMAIN)
# en de .env van de dienst zelf (secrets)
dc() {
  local dir="$1"; shift
  local args=()
  if [ -f "$ROOT/.env" ]; then args+=(--env-file "$ROOT/.env"); fi
  if [ -f "$ROOT/$dir/.env" ]; then args+=(--env-file "$ROOT/$dir/.env"); fi
  if [ "$PROD" = true ] && [ -f "$ROOT/$dir/docker-compose.prod.yml" ]; then
    args+=(-f docker-compose.yml -f docker-compose.prod.yml)
  fi
  (cd "$ROOT/$dir" && docker compose "${args[@]}" "$@")
}

case "$ACTION" in
  build)  for s in "${SERVICES[@]}"; do dc "$s" build; done ;;
  up)     for s in "${SERVICES[@]}"; do dc "$s" up -d; done ;;
  pull)   for s in "${SERVICES[@]}"; do dc "$s" pull; done ;;
  ps)     for s in "${SERVICES[@]}"; do echo "== $s"; dc "$s" ps; done ;;
  config) for s in "${SERVICES[@]}"; do echo "== $s"; dc "$s" config | grep -E "Host\(|PUBLICURL|BASE_DOMAIN|DOMAIN:|certresolver" || true; done ;;
  down)   for ((i=${#SERVICES[@]}-1; i>=0; i--)); do dc "${SERVICES[$i]}" down; done ;;
  *) echo "Onbekende actie: $ACTION"; exit 1 ;;
esac
