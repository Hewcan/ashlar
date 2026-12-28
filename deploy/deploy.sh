#!/usr/bin/env bash
# Checks the configuration, builds the image and starts Ashlar.
set -euo pipefail
cd "$(dirname "$0")"
ENV_FILE=../.env
[[ -f $ENV_FILE ]] || { echo "Missing .env: copy .env.example and fill it in" >&2; exit 1; }

value() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n1 | tr -d "\"'\r"; }

bind_ip=$(value AGENT_BIND_IP)
case $bind_ip in
  '' | 0.0.0.0 | '::' | '[::]' | '*')
    echo "AGENT_BIND_IP must be 127.0.0.1 (behind a TLS proxy) or a private IP, never empty or 0.0.0.0" >&2
    exit 1
    ;;
esac
network=$(value SHARED_NETWORK)
docker network inspect "$network" >/dev/null 2>&1 || {
  echo "Docker network '$network' (SHARED_NETWORK) does not exist" >&2
  exit 1
}

compose=(docker compose --env-file "$ENV_FILE" -f compose.yml)
"${compose[@]}" build migrate
"${compose[@]}" up -d --wait
"${compose[@]}" ps
