#!/usr/bin/env bash
# Replaces the whole database with a backup. Usage: restore.sh file.dump [--yes]
set -euo pipefail
file=$(realpath "${1:?Usage: restore.sh file.dump [--yes]}")
cd "$(dirname "$0")"
compose=(docker compose -p "${COMPOSE_PROJECT_NAME:-ashlar}" --env-file "${ENV_FILE:-../.env}" -f compose.yml)

"${compose[@]}" exec -T db pg_restore --list <"$file" >/dev/null
if [[ ${2:-} != --yes ]]; then
  read -rp "This replaces ALL current data with $(basename "$file"). Type 'restore' to continue: " answer
  [[ $answer == restore ]] || { echo "Cancelled"; exit 1; }
fi
"${compose[@]}" stop api worker
"${compose[@]}" exec -T db dropdb -U ashlar --force --if-exists ashlar
"${compose[@]}" exec -T db createdb -U ashlar ashlar
"${compose[@]}" exec -T db pg_restore -U ashlar -d ashlar --no-owner --exit-on-error <"$file"
# Applies migrations newer than the backup before starting again.
"${compose[@]}" up -d --wait
echo "Restored $(basename "$file")"
