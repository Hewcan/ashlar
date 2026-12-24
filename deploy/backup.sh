#!/usr/bin/env bash
# Dumps the database to a verified file and removes old copies.
# Usage: backup.sh [directory]    BACKUP_KEEP_DAYS (default 14) controls the rotation.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
target=${1:-${BACKUP_DIR:-../backups}}
keep_days=${BACKUP_KEEP_DAYS:-14}
compose=(docker compose -p "${COMPOSE_PROJECT_NAME:-ashlar}" --env-file "${ENV_FILE:-../.env}" -f compose.yml)

mkdir -p "$target"
file="$target/ashlar-$(date +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$file.tmp"' EXIT
"${compose[@]}" exec -T db pg_dump -U ashlar -d ashlar -Fc >"$file.tmp"
# An unreadable or truncated dump must not count as a backup.
"${compose[@]}" exec -T db pg_restore --list <"$file.tmp" >/dev/null
mv "$file.tmp" "$file"
find "$target" -maxdepth 1 -name 'ashlar-*.dump' -mtime "+$keep_days" -delete
echo "$file"
