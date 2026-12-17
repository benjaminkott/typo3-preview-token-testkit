#!/bin/bash
# Runs the test suite against the test instance of setup.sh:
#
#   ./run-tests.sh                   build the mini site, then all Playwright tests
#   ./run-tests.sh deploy            only build the mini site
#   ./run-tests.sh tests [args]      only the Playwright tests; args go to "playwright test",
#                                    e.g. --grep "Read-only" or --headed
#   ./run-tests.sh mutation [n]      remove each guard in n copies of core/ and run the PHP and JS tests (slow)
#
# Logs and HTML reports go to results/<time>/. The exit code is 1 if a test failed.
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

# run_playwright <name> <user> <workspace> <arguments of playwright test>
# Puts <user> into <workspace> and runs the tests as that user. Log and HTML report: results/<time>/<name>.
run_playwright() {
  local name=$1 user=$2 workspace=$3
  shift 3
  local log=$RESULTS/$name.log
  typo3 preview:minisite:workspace "$user" "$workspace" > /dev/null
  if (cd "$KIT/browser" && MINI_USER=$user MINI_WORKSPACE=$workspace REPORT_DIR=$RESULTS/$name \
      npx playwright test --pass-with-no-tests "$@") > "$log" 2>&1; then
    echo "PASS  $name: $(summary "$log")"
  else
    failed=1
    echo "FAIL  $name: $(summary "$log")"
    grep -E '^\s+✘' "$log" | head -10
  fi
}

summary() {
  grep -E '^\s+[0-9]+ (passed|failed|flaky|skipped|did not run)' "$1" | tr -s ' ' | paste -sd, -
}

# guards logs in as editor and admin itself, with both in the live workspace. interaction and compare
# run as admin in the live workspace and as editor in the workspace of the mini site.
run_tests() {
  typo3 preview:minisite:workspace admin 0 > /dev/null
  run_playwright guards editor 0 tests/guards.spec.js "$@"
  run_playwright admin-live admin 0 tests/interaction.spec.js tests/compare.spec.js "$@"
  run_playwright editor-workspace editor 9200 tests/interaction.spec.js tests/compare.spec.js "$@"
  typo3 preview:minisite:workspace editor 0 > /dev/null
}

case "${1:-all}" in
  all) run_deploy; run_tests ;;
  deploy) run_deploy ;;
  tests) shift; run_tests "$@" ;;
  mutation) "$KIT/mutation/run.sh" "${2:-2}" "$RESULTS" || failed=1 ;;
  *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
echo "Logs: $RESULTS"
exit $failed
