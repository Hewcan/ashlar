#!/usr/bin/env bash
# Replaces the whole database with a backup. Usage: restore.sh file.dump [--yes]
# The backup is restored and migrated in a temporary database: if that fails, the current data stays.
set -euo pipefail
file=$(realpath "${1:?Usage: restore.sh file.dump [--yes]}")
cd "$(dirname "$0")"
compose=(docker compose -p "${COMPOSE_PROJECT_NAME:-ashlar}" --env-file "${ENV_FILE:-../.env}" -f compose.yml)

"${compose[@]}" exec -T db pg_restore --list <"$file" >/dev/null
if [[ ${2:-} != --yes ]]; then
  read -rp "This replaces ALL current data with $(basename "$file"). Type 'restore' to continue: " answer
  [[ $answer == restore ]] || { echo "Cancelled"; exit 1; }
fi

drop() { "${compose[@]}" exec -T db dropdb -U ashlar --force --if-exists "$1" </dev/null; }
stopped=
cleanup() {
  drop ashlar_restore || true
  [[ -z $stopped ]] || "${compose[@]}" start api worker
}
trap cleanup EXIT

drop ashlar_restore
"${compose[@]}" exec -T db createdb -U ashlar ashlar_restore </dev/null
"${compose[@]}" exec -T db pg_restore -U ashlar -d ashlar_restore --no-owner --exit-on-error <"$file"
# Applies migrations newer than the backup.
# shellcheck disable=SC2016 # DATABASE_URL expands inside the container.
"${compose[@]}" run --rm -T migrate \
  sh -c 'DATABASE_URL="${DATABASE_URL%/*}/ashlar_restore" exec node dist/migrate.js' </dev/null
# Left behind only if a previous run was interrupted after its swap.
drop ashlar_old

stopped=1
"${compose[@]}" stop api worker
# In one transaction, so there is always a complete database called ashlar.
"${compose[@]}" exec -T db psql -U ashlar -d postgres -q -o /dev/null -v ON_ERROR_STOP=1 --single-transaction -f - <<'SQL'
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'ashlar';
SELECT 'ALTER DATABASE ashlar RENAME TO ashlar_old' FROM pg_database WHERE datname = 'ashlar' \gexec
ALTER DATABASE ashlar_restore RENAME TO ashlar;
SQL
drop ashlar_old
stopped=
"${compose[@]}" up -d --wait
echo "Restored $(basename "$file")"
