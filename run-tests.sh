#!/bin/bash
# Runs the test suite against the test instance that setup.sh built from core/.
#
#   ./run-tests.sh              build the mini site, then all probes: guards, and interaction and compare
#                               live as mini-admin and in the workspace as mini-editor
#   ./run-tests.sh deploy       only build the mini site
#   ./run-tests.sh probes       all probes without building the mini site again
#   ./run-tests.sh mutation [n] remove each guard in n copies of core/ (default 2) and run the tests; slow.
#                               MUTATION_FILTER=redirect runs only the mutations with this text in their name.
#
# The logs go to results/<time>/. The exit code is 1 if a check failed.
set -e
K=$(cd "$(dirname "$0")" && pwd)
. "$K/lib/env.sh"
[ -L "$K/core" ] && [ -f "$K/.env" ] || { echo "Run ./setup.sh <core checkout> first."; exit 2; }
cd "$K"
OUT=$K/results/$(date +%Y-%m-%d-%H%M%S); mkdir -p "$OUT"; failed=0

deploy(){ "$K/instance/deploy.sh" > "$OUT/deploy.log" 2>&1 || { tail -20 "$OUT/deploy.log"; exit 1; }; grep -E 'Checksum|Warning' "$OUT/deploy.log"; }
probe(){ # probe <name> <log> [user]
  local log=$OUT/$2.log
  if (cd "$K/browser" && MINI_USER=${3:-mini-admin} timeout 1200 node run.mjs "$1") > "$log" 2>&1; then echo "PASS  $2: $(head -1 "$log")"
  else failed=1; echo "FAIL  $2: $(head -1 "$log")"; grep -E '^(FAIL|DIFFERENT)' "$log" | head -5 | sed 's/^/      /'; fi; }
probes(){
  "$K/instance/workspace.sh" mini-admin 0 > /dev/null; "$K/instance/workspace.sh" mini-editor 0 > /dev/null
  probe guards guards
  probe interaction interaction-admin-live mini-admin
  probe compare compare-admin-live mini-admin
  "$K/instance/workspace.sh" mini-editor 9200 > /dev/null
  probe interaction interaction-editor-workspace mini-editor
  probe compare compare-editor-workspace mini-editor
  "$K/instance/workspace.sh" mini-editor 0 > /dev/null; }
mutation(){
  # Copies of core/ with their own vendor/ and Build/node_modules, so nothing is written into the checkout
  local base=${MUTATION_DIR:-$HOME/.cache/typo3-preview-token-testkit} copies=() filter=()
  [ -n "$MUTATION_FILTER" ] && filter=("-k$MUTATION_FILTER")
  mkdir -p "$base/1"
  echo "Copy 1 of core/ to $base/1, with composer install and npm ci"
  rsync -a --delete --exclude .git --exclude .vscode --exclude vendor --exclude Build/node_modules --exclude typo3temp --exclude typo3conf "$(cd -P "$K/core" && pwd)/" "$base/1/"
  (cd "$base/1" && CI=true ./Build/Scripts/runTests.sh $RUNTESTS_ARGS -s composer -- install --no-progress --no-interaction > "$OUT/copy-composer.log" 2>&1) || { tail -5 "$OUT/copy-composer.log"; exit 1; }
  (cd "$base/1" && CI=true ./Build/Scripts/runTests.sh $RUNTESTS_ARGS -s npm -- ci > "$OUT/copy-npm.log" 2>&1) || { tail -5 "$OUT/copy-npm.log"; exit 1; }
  copies+=("$base/1")
  for i in $(seq 2 "${1:-2}"); do
    echo "Copy $i"; mkdir -p "$base/$i"; rsync -a --delete "$base/1/" "$base/$i/"; copies+=("$base/$i")
  done
  python3 -I "$K/mutation/mutate-php.py" "${copies[@]}" "${filter[@]}" | tee "$OUT/mutation-php.log"
  python3 -I "$K/mutation/mutate-js.py" "${copies[0]}" "${filter[@]}" | tee "$OUT/mutation-js.log"
  grep -qE '^(SURVIVED|CRASH|NOT APPLIED|NO BUILD)' "$OUT"/mutation-*.log && failed=1
  [ -n "$KEEP_COPIES" ] || rm -rf "${copies[@]}"; }

case "${1:-all}" in
  all) deploy; probes ;;
  deploy) deploy ;;
  probes) probes ;;
  mutation) mutation "$2" ;;
  *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
echo "Logs: $OUT"
exit $failed
