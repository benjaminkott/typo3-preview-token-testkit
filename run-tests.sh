#!/bin/bash
# Runs the test suite against the test instance of setup.sh:
#
#   ./run-tests.sh                   build the mini site, then all Playwright tests
#   ./run-tests.sh deploy            only build the mini site
#   ./run-tests.sh tests [args]      only the Playwright tests; args go to "playwright test",
#                                    e.g. --grep "Read-only" or --headed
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

# The state of the linked core, as a label for the reports: chain, a part of it, base or another commit
core_label() {
  local head short line
  head=$(git -C "$KIT/core" rev-parse HEAD)
  short=${head:0:7}
  if [ "$head" = "$TIP" ]; then
    echo "chain $short"
  elif [ "$head" = "$BASE" ]; then
    echo "base $short"
  elif line=$(grep -m1 " $head " <<< "$CHAIN"); then
    echo "chain up to $(cut -d' ' -f1 <<< "$line") $short"
  else
    echo "core $short"
  fi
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
    "$RESULTS/run.json" "$LABEL" "$(git -C "$KIT/core" rev-parse HEAD)" "$(core_label)" "$checksum" "$*"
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

# run_playwright <name> <user> <workspace> <arguments of playwright test>
# Puts <user> into <workspace> and runs the tests as that user. Log and HTML report: results/<time>/<name>.
run_playwright() {
  local name=$1 user=$2 workspace=$3
  shift 3
  local log=$RESULTS/$name.log
  typo3 preview:minisite:workspace "$user" "$workspace" > /dev/null
  if (cd "$KIT/browser" && MINI_USER=$user MINI_WORKSPACE=$workspace REPORT_DIR=$RESULTS/$name \
      RUN_NAME="$LABEL · $name" npx playwright test --pass-with-no-tests "$@") > "$log" 2>&1; then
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
  LABEL=${RUN_LABEL:-$(core_label)}
  write_run_json "$@"
  echo "Run: $LABEL"
  typo3 preview:minisite:workspace admin 0 > /dev/null
  run_playwright guards editor 0 tests/guards.spec.js "$@"
  run_playwright admin-live admin 0 tests/interaction.spec.js tests/compare.spec.js "$@"
  run_playwright editor-workspace editor 9200 tests/interaction.spec.js tests/compare.spec.js "$@"
  typo3 preview:minisite:workspace editor 0 > /dev/null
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
    for zip in "$dir"/*/blob/*.zip; do
      [ -f "$zip" ] && cp "$zip" "$blobs/$(basename "$dir")-$(basename "$(dirname "$(dirname "$zip")")").zip"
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
