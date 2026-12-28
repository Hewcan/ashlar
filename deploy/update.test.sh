#!/usr/bin/env bash
# Checks update.sh with fake commands: it needs no server, Docker or systemd.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# A copy, because the supervisor update installs what the build leaves in the repository.
repo=$tmp/repo
mkdir -p "$repo/deploy" "$repo/packages/supervisor/dist" "$tmp/bin"
cp update.sh "$repo/deploy/"
echo new >"$repo/packages/supervisor/dist/ashlar-supervisor.js"

# Every fake records its call. It fails if the call contains $FAIL and claims a task if it contains $CLAIM.
cat >"$tmp/bin/fake" <<'FAKE'
#!/usr/bin/env bash
call="$(basename "$0") $*"
echo "$call" >>"$CALLS"
if [[ -n ${CLAIM:-} && $call == *"$CLAIM"* ]]; then touch "$STATE/task.json"; fi
if [[ -n ${FAIL:-} && $call == *"$FAIL"* ]]; then exit 1; fi
if [[ $call == journalctl* ]]; then echo "$JOURNAL"; fi
FAKE
chmod +x "$tmp/bin/fake"
for name in ssh git npm systemctl journalctl sleep; do ln -s fake "$tmp/bin/$name"; done

export HOME=$tmp/home CALLS=$tmp/calls PATH=$tmp/bin:$PATH
unset XDG_CONFIG_HOME XDG_STATE_HOME ASHLAR_SSH ASHLAR_DIR ASHLAR_AGENT
bundle=$HOME/.local/lib/ashlar-supervisor/ashlar-supervisor.js
env_file=$HOME/.config/ashlar-supervisor/test.env

reset() {
  rm -rf "$HOME"
  export STATE=$HOME/.local/state/ashlar-supervisor/slug JOURNAL='{"level":"info","event":"connected"}'
  mkdir -p "$STATE/worktrees" "$HOME/.config/ashlar" "$(dirname "$env_file")"
  printf '%s\n' ASHLAR_SSH=host 'ASHLAR_DIR="/srv/my app"' ASHLAR_AGENT=test >"$HOME/.config/ashlar/deploy.conf"
  echo SUPERVISOR_AGENT=slug >"$env_file"
  : >"$CALLS"
}
fail() { echo "FAIL: $1" >&2; cat "$tmp/out" "$CALLS" >&2; exit 1; }
succeeds() { bash "$repo/deploy/update.sh" "$1" >"$tmp/out" 2>&1 || fail "$1 should succeed"; }
# update.sh $1 must fail and say $2.
fails() {
  if bash "$repo/deploy/update.sh" "$1" >"$tmp/out" 2>&1; then fail "$1 should fail: $2"; fi
  grep -qF -- "$2" "$tmp/out" || fail "the output does not say: $2"
}
not_called() { if grep -qF -- "$1" "$CALLS"; then fail "called: $1"; fi; }

reset
succeeds all
cat >"$tmp/expected" <<'EXPECTED'
ssh -n -- host cd /srv/my\ app && bash deploy/backup.sh
ssh -n -- host cd /srv/my\ app && git pull --ff-only
ssh -n -- host cd /srv/my\ app && bash deploy/deploy.sh
git pull --ff-only
npm ci
npm run build -w @ashlar/supervisor
systemctl --user restart ashlar-supervisor@test
EXPECTED
grep -v '^journalctl' "$CALLS" | diff "$tmp/expected" - || fail 'wrong steps'
[[ $(<"$bundle") == new ]] || fail 'the bundle was not installed'

reset
succeeds server
not_called npm
reset
succeeds supervisor
not_called ssh

reset
fails '' Usage
fails other Usage

# A missing setting stops everything before the first step.
reset
sed -i /ASHLAR_AGENT/d "$HOME/.config/ashlar/deploy.conf"
fails all ASHLAR_AGENT
not_called ssh
reset
rm "$HOME/.config/ashlar/deploy.conf"
fails server ASHLAR_SSH
reset
rm "$env_file"
fails all 'is ashlar-supervisor@test installed'
not_called ssh

# The first error stops the rest and names the step.
reset
FAIL=backup.sh fails all 'FAILED at step: server: backup'
not_called 'git pull'
reset
FAIL='git pull' fails all 'FAILED at step: server: git pull'
not_called deploy.sh
reset
FAIL=deploy.sh fails all 'FAILED at step: server: deploy'
not_called npm
reset
FAIL='git pull' fails supervisor 'FAILED at step: supervisor: git pull'
not_called npm
reset
FAIL='npm ci' fails supervisor 'FAILED at step: supervisor: npm ci'
not_called 'npm run'
reset
FAIL='npm run' fails supervisor 'FAILED at step: supervisor: build'
[[ ! -e $bundle ]] || fail 'installed after a failed build'
not_called systemctl
reset
FAIL=restart fails supervisor 'FAILED at step: supervisor: restart'

# With a task in progress there is no restart, wherever the state is.
reset
touch "$STATE/task.json"
fails supervisor 'task in progress'
not_called git
reset
export STATE=$HOME/data
mkdir -p "$STATE/worktrees"
touch "$STATE/task.json"
echo "SUPERVISOR_DATA_DIR=\"$STATE\"" >>"$env_file"
fails supervisor 'task in progress'
reset
CLAIM='npm run' fails supervisor 'FAILED at step: supervisor: check that it is still idle'
[[ ! -e $bundle ]] || fail 'installed with a task in progress'
not_called systemctl
reset
rm -r "$STATE"
fails supervisor 'No supervisor state'

reset
JOURNAL='{"event":"step_failed"}' fails supervisor 'did not connect'
grep -qF step_failed "$tmp/out" || fail 'the log is not shown'
echo OK
