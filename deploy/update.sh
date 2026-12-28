#!/usr/bin/env bash
# Updates what is in service. Usage: update.sh server|supervisor|all
# server: over SSH, from any machine. supervisor: on the machine where its user service runs.
# Settings, outside the repository: ~/.config/ashlar/deploy.conf. See docs/deploy.md.
set -euo pipefail
cd "$(dirname "$0")/.."
target=${1:-}
[[ $target =~ ^(server|supervisor|all)$ ]] || { echo "Usage: update.sh server|supervisor|all" >&2; exit 2; }

current='read the settings'
trap 'code=$?; ((code == 0)) || echo "FAILED at step: $current" >&2' EXIT
step() {
  current=$1
  echo "==> $current"
}

conf=${XDG_CONFIG_HOME:-$HOME/.config}/ashlar/deploy.conf
# shellcheck source=/dev/null
if [[ -f $conf ]]; then . "$conf"; fi
# Everything is checked first: a missing setting must not leave half an update.
if [[ $target != supervisor ]]; then
  : "${ASHLAR_SSH:?Set it in $conf}" "${ASHLAR_DIR:?Set it in $conf}"
fi
if [[ $target != server ]]; then
  : "${ASHLAR_AGENT:?Set it in $conf}"
  unit=ashlar-supervisor@$ASHLAR_AGENT
  env_file=$HOME/.config/ashlar-supervisor/$ASHLAR_AGENT.env
  [[ -f $env_file ]] || { echo "Missing $env_file: is $unit installed on this machine?" >&2; exit 1; }
fi

# shellcheck disable=SC2029 # The folder is meant to expand here, already quoted.
remote() { ssh -n -- "$ASHLAR_SSH" "cd $(printf %q "$ASHLAR_DIR") && $1"; }

update_server() {
  step 'server: backup'
  remote 'bash deploy/backup.sh'
  step 'server: git pull'
  remote 'git pull --ff-only'
  # deploy.sh ends with "up --wait", which fails unless every service is healthy.
  step 'server: deploy and wait until healthy'
  remote 'bash deploy/deploy.sh'
}

value() { sed -n "s/^$1=//p" "$env_file" | tail -n1 | tr -d "\"'\r"; }

# The same folder as in packages/supervisor/src/config.ts
check_idle() {
  local dir slug state_home
  dir=$(value SUPERVISOR_DATA_DIR)
  if [[ -z $dir ]]; then
    slug=$(value SUPERVISOR_AGENT)
    state_home=$(value XDG_STATE_HOME)
    dir=${state_home:-${XDG_STATE_HOME:-$HOME/.local/state}}/ashlar-supervisor/$slug
  fi
  # The supervisor always creates it: without it, this would be looking in the wrong place.
  [[ -d $dir/worktrees ]] || { echo "No supervisor state in $dir" >&2; exit 1; }
  if [[ -e $dir/task.json ]]; then
    echo "$unit has a task in progress and restarting would block it. It was not restarted:" >&2
    echo "run 'bash deploy/update.sh supervisor' again when $dir/task.json is gone." >&2
    exit 1
  fi
}

update_supervisor() {
  local bundle=$HOME/.local/lib/ashlar-supervisor/ashlar-supervisor.js since logs
  step 'supervisor: check that it is idle'
  check_idle
  step 'supervisor: git pull'
  git pull --ff-only
  step 'supervisor: npm ci'
  npm ci
  step 'supervisor: build'
  npm run build -w @ashlar/supervisor
  # shortcut: a task claimed between this check and the restart is still interrupted, use a lock if it happens
  step 'supervisor: check that it is still idle'
  check_idle
  step 'supervisor: install'
  install -Dm644 packages/supervisor/dist/ashlar-supervisor.js "$bundle"
  step 'supervisor: restart'
  since=$(date +%s)
  systemctl --user restart "$unit"
  step 'supervisor: wait until connected'
  for _ in {1..30}; do
    logs=$(journalctl --user -u "$unit" --since "@$since" -o cat --no-pager)
    if [[ $logs == *'"event":"connected"'* ]]; then
      echo "$unit is connected"
      return
    fi
    sleep 2
  done
  echo "$unit did not connect in 60 seconds. Its log:" >&2
  tail -n 20 <<<"$logs" >&2
  exit 1
}

if [[ $target != supervisor ]]; then update_server; fi
if [[ $target != server ]]; then update_supervisor; fi
