#!/usr/bin/env bash
# Gebruik: ./stack.sh up | down | ps | pull
set -euo pipefail
cd "$(dirname "$0")"

# Volgorde telt: traefik maakt het proxy-netwerk, authelia levert de middleware
SERVICES=(traefik authelia info uptime-kuma vaultwarden vikunja predictor)
ACTION="${1:-up}"

case "$ACTION" in
  up)   for s in "${SERVICES[@]}"; do (cd "$s" && docker compose up -d --build); done ;;
  pull) for s in "${SERVICES[@]}"; do (cd "$s" && docker compose pull); done ;;
  ps)   for s in "${SERVICES[@]}"; do echo "== $s"; (cd "$s" && docker compose ps); done ;;
  down) for ((i=${#SERVICES[@]}-1; i>=0; i--)); do (cd "${SERVICES[$i]}" && docker compose down); done ;;
  *)    echo "Onbekende actie: $ACTION"; exit 1 ;;
esac
