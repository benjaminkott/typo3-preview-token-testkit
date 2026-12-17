#!/bin/bash
# Runs the test suite against the test instance of setup.sh:
#
#   ./run-tests.sh                   build the mini site, then all Playwright tests
#   ./run-tests.sh deploy            only build the mini site
#   ./run-tests.sh tests [args]      only the Playwright tests; args go to "playwright test",
#                                    e.g. --grep "Read-only", --project "*guards" or --headed
#   ./run-tests.sh mutation [n]      remove each guard in n copies of core/ and run the PHP and JS tests (slow)
#
#   ./run-tests.sh compare [run ...] compare runs test by test, default the last two
#   ./run-tests.sh report [run ...]  one Playwright HTML report of several runs, default the last one
#   ./run-tests.sh show [port]       serve results/ on http://127.0.0.1:9400/ for the pages and reports
#
# Each run goes to results/<time>/ with logs, HTML reports and run.json. A run is named by its folder or
# "last". RUN_LABEL names the run in the reports, default from core.lock, e.g. "chain 24fc314".
# The exit code is 1 if a test failed.
set -e
. "$(dirname "$0")/lib/common.sh"
. "$KIT/core.lock"
failed=0

new_results() {
  if [ ! -L "$KIT/core" ]; then
    echo "Run ./setup.sh <core checkout> first."
    exit 2
  fi
  RESULTS=$KIT/results/$(date +%Y-%m-%d-%H%M%S)
  mkdir -p "$RESULTS"
}

# Writes results/<time>/run.json, which compare and report read
write_run_json() {
  local checksum=""
  if [ -f "$RESULTS/deploy.log" ]; then
    checksum=$(grep -o 'Checksum: .*' "$RESULTS/deploy.log" | cut -d' ' -f2-)
  fi
  node -e 'const [file, label, core, state, checksum, args] = process.argv.slice(1);
    require("fs").writeFileSync(file, JSON.stringify({ label, core, state, checksum: checksum || null,
      arguments: args, time: new Date().toISOString() }, null, 2) + "\n");' \
    "$RESULTS/run.json" "$LABEL" "$(git -C "$KIT/core" rev-parse HEAD)" "$(RUN_LABEL= node "$KIT/browser/support/run-label.js")" "$checksum" "$*"
}

# run_dir <name of a run, its folder or "last"> [<n>]: the folder; "last" with n = 2 is the second last run
run_dir() {
  if [ "$1" = last ]; then
    find "$KIT/results" -mindepth 2 -maxdepth 2 -name run.json -printf '%h\n' | sort | tail -n "${2:-1}" | head -1
  elif [ -d "$1" ]; then
    (cd "$1" && pwd)
  elif [ -d "$KIT/results/$1" ]; then
    echo "$KIT/results/$1"
  else
    echo "No run $1 in results/" >&2
    exit 2
  fi
}

run_deploy() {
  if ! deploy > "$RESULTS/deploy.log" 2>&1; then
    tail -20 "$RESULTS/deploy.log"
    exit 1
  fi
  grep -E 'Checksum|Warning' "$RESULTS/deploy.log"
}

# All Playwright tests in one run: the projects guards, admin-live and editor-workspace of
# browser/playwright.config.js, one after the other. Each project logs its users in and puts them
# into its workspace itself. Log, HTML report, results.json and blob report go to results/<time>/.
run_tests() {
  LABEL=$(node "$KIT/browser/support/run-label.js")
  write_run_json "$@"
  echo "Run: $LABEL"
  if (cd "$KIT/browser" && REPORT_DIR=$RESULTS RUN_LABEL=$LABEL \
      npx playwright test --pass-with-no-tests "$@") > "$RESULTS/tests.log" 2>&1; then
    echo "PASS  $(summary "$RESULTS/tests.log")"
  else
    failed=1
    echo "FAIL  $(summary "$RESULTS/tests.log")"
    grep -E '^\s+✘' "$RESULTS/tests.log" | head -15
  fi
}

summary() {
  grep -E '^\s+[0-9]+ (passed|failed|flaky|skipped|did not run)' "$1" | tr -s ' ' | paste -sd, -
}

# compare [run ...]: a page with one line per test and one column per run
run_compare() {
  local runs=() run
  if [ $# -eq 0 ]; then
    set -- "$(run_dir last 2)" "$(run_dir last)"
  fi
  for run in "$@"; do
    runs+=("$(run_dir "$run")")
  done
  node "$KIT/lib/compare-runs.mjs" "$KIT/results/compare-$(date +%Y-%m-%d-%H%M%S)" "${runs[@]}"
  echo "Show it: ./run-tests.sh show"
}

# report [run ...]: merges the blob reports of the runs into one Playwright HTML report
run_report() {
  local blobs out run dir zip
  blobs=$(mktemp -d)
  out=$KIT/results/report-$(date +%Y-%m-%d-%H%M%S)
  for run in "${@:-last}"; do
    dir=$(run_dir "$run")
    for zip in "$dir"/blob/*.zip "$dir"/*/blob/*.zip; do
      [ -f "$zip" ] && cp "$zip" "$blobs/$(basename "$dir")-$(basename "$zip")"
    done
  done
  (cd "$KIT/browser" && PLAYWRIGHT_HTML_OUTPUT_DIR=$out PLAYWRIGHT_HTML_OPEN=never \
    npx playwright merge-reports --reporter html "$blobs" > /dev/null)
  rm -rf "$blobs"
  echo "Report: $out"
  echo "Show it: ./run-tests.sh show"
}

case "${1:-all}" in
  all) new_results; run_deploy; run_tests ;;
  deploy) new_results; run_deploy ;;
  tests) shift; new_results; run_tests "$@" ;;
  mutation) new_results; "$KIT/mutation/run.sh" "${2:-2}" "$RESULTS" || failed=1 ;;
  compare) shift; run_compare "$@"; exit 0 ;;
  report) shift; run_report "$@"; exit 0 ;;
  show) mkdir -p "$KIT/results"; exec node "$KIT/lib/serve.mjs" "$KIT/results" "${2:-9400}" ;;
  *) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
echo "Logs: $RESULTS"
exit $failed
