#!/usr/bin/env bash
# Checks restore.sh against a disposable Compose project. Needs Docker; builds the image.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
export COMPOSE_PROJECT_NAME=ashlar-restore-test ENV_FILE=$tmp/env
cat >"$ENV_FILE" <<'ENV'
ASHLAR_TAG=restore-test
POSTGRES_PASSWORD=test
APP_SECRET=restore-test-restore-test-restore-test-restore-test-restore-test
ADMIN_PASSWORD=restore-test-password
PUBLIC_URL=http://localhost:39000
AGENT_BIND_IP=127.0.0.1
WEB_PUBLISHED_PORT=39000
AGENT_PUBLISHED_PORT=39001
SHARED_NETWORK=ashlar-restore-test-shared
ENV
compose=(docker compose --env-file "$ENV_FILE" -f compose.yml)
cleanup() {
  "${compose[@]}" down -v || true
  docker network rm ashlar-restore-test-shared || true
  rm -rf "$tmp"
}
trap cleanup EXIT

sql() { "${compose[@]}" exec -T db psql -U ashlar -d ashlar -qtAc "$1" </dev/null; }
fail() { echo "FAIL: $1" >&2; exit 1; }
# The data must be $1, with no leftover databases and the services running.
check() {
  [[ $(sql 'SELECT v FROM marker') == "$1" ]] || fail "expected the $1 data"
  [[ $(sql "SELECT count(*) FROM pg_database WHERE datname LIKE 'ashlar%'") == 1 ]] || fail 'leftover databases'
  [[ $("${compose[@]}" ps --services --status running | sort | xargs) == 'api db worker' ]] || fail 'services not running'
}

docker network create ashlar-restore-test-shared >/dev/null
"${compose[@]}" build migrate
"${compose[@]}" up -d --wait
sql "CREATE TABLE marker AS SELECT 'backup' AS v, string_agg(md5(i::text), '') AS filler FROM generate_series(1, 50000) i"
good=$(bash backup.sh "$tmp")
sql "UPDATE marker SET v = 'current'"

# pg_restore --list accepts a dump with truncated data; restoring it fails.
head -c $(($(stat -c %s "$good") / 2)) "$good" >"$tmp/truncated.dump"
"${compose[@]}" exec -T db pg_restore --list <"$tmp/truncated.dump" >/dev/null || fail 'the truncated dump must pass --list'
if bash restore.sh "$tmp/truncated.dump" --yes; then fail 'a truncated dump was accepted'; fi
check current

# Restores, but the migrations fail because their history is missing and the tables exist.
sql 'ALTER SCHEMA drizzle RENAME TO hidden'
unmigratable=$(bash backup.sh "$tmp/unmigratable")
sql 'ALTER SCHEMA hidden RENAME TO drizzle'
if bash restore.sh "$unmigratable" --yes; then fail 'a dump that cannot be migrated was accepted'; fi
check current

# The swap fails with the API already stopped: it must start again.
# shellcheck disable=SC2329 # Invoked indirectly, by the script under test.
docker() {
  if [[ $* == *--single-transaction* ]]; then return 1; fi
  command docker "$@"
}
export -f docker
if bash restore.sh "$good" --yes; then fail 'a failed swap was reported as a success'; fi
unset -f docker
check current

bash restore.sh "$good" --yes
check backup
echo OK
