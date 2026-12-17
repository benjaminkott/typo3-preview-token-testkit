#!/bin/bash
# Runs the test suite against the test instance of setup.sh:
#
#   ./run-tests.sh                build the mini site, then all probes
#   ./run-tests.sh deploy         only build the mini site
#   ./run-tests.sh probes         only the probes
#   ./run-tests.sh mutation [n]   remove each guard in n copies of core/ and run the tests (slow)
#
# The logs go to results/<time>/. The exit code is 1 if a check failed.
set -e
. "$(dirname "$0")/lib/common.sh"

if [ ! -L "$KIT/core" ]; then
  echo "Run ./setup.sh <core checkout> first."
  exit 2
fi
RESULTS=$KIT/results/$(date +%Y-%m-%d-%H%M%S)
mkdir -p "$RESULTS"
failed=0

run_deploy() {
  if ! deploy > "$RESULTS/deploy.log" 2>&1; then
    tail -20 "$RESULTS/deploy.log"
    exit 1
  fi
  grep -E 'Checksum|Warning' "$RESULTS/deploy.log"
}

# probe <probe> <user> <name of the log>
probe() {
  local log=$RESULTS/$3.log
  # The probes have time limits of their own; this one only ends a run that hangs anyway
  if (cd "$KIT/browser" && MINI_USER=$2 timeout 1200 node run.mjs "$1") > "$log" 2>&1; then
    echo "PASS  $3: $(head -1 "$log")"
  else
    failed=1
    echo "FAIL  $3: $(head -1 "$log")"
    grep -E '^(FAIL|DIFFERENT)' "$log" | head -5 | sed 's/^/      /'
  fi
}

# guards logs in as editor itself. interaction and compare run as admin in the live workspace and as
# editor in the workspace of the mini site.
run_probes() {
  typo3 preview:minisite:workspace admin 0 > /dev/null
  typo3 preview:minisite:workspace editor 0 > /dev/null
  probe guards editor guards
  probe interaction admin interaction-admin-live
  probe compare admin compare-admin-live
  typo3 preview:minisite:workspace editor 9200 > /dev/null
  probe interaction editor interaction-editor-workspace
  probe compare editor compare-editor-workspace
  typo3 preview:minisite:workspace editor 0 > /dev/null
}

case "${1:-all}" in
  all) run_deploy; run_probes ;;
  deploy) run_deploy ;;
  probes) run_probes ;;
  mutation) "$KIT/mutation/run.sh" "${2:-2}" "$RESULTS" || failed=1 ;;
  *) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
echo "Logs: $RESULTS"
exit $failed
