#!/bin/bash
# The commands behind the targets of the Makefile; see "make help".
#
#   lib/run.sh all | deploy | tests [args] | mutation [n] | compare [run ...] | report [run ...] | show
#   lib/run.sh clean [name ...]
#
# Each run goes to results/<time>/ with logs, HTML reports and run.json. A run is named by its folder or
# "last". RUN_LABEL names the run in the reports, default from core.lock, e.g. "chain cac57fd".
# The exit code is 1 if a test failed.
set -e
. "$(dirname "$0")/common.sh"
. "$KIT/core.lock"
failed=0
# Runs of a variant do not stand for the default one, see run_key()
variant_argument=()
[ "$VARIANT" = default ] || variant_argument=("VARIANT=$VARIANT")
[ "$ENGINE" = chromium ] || variant_argument+=("ENGINE=$ENGINE")

new_results() {
  if [ ! -L "$KIT/core" ]; then
    echo "Link a core first: make setup CORE=<core checkout>"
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
  # "tests" is the state of the tests (tests_hash), so make versions can reuse the run for the same core
  node -e 'const [file, label, core, tests, state, checksum, args] = process.argv.slice(1);
    require("fs").writeFileSync(file, JSON.stringify({ label, core, tests, state, checksum: checksum || null,
      arguments: args, time: new Date().toISOString() }, null, 2) + "\n");' \
    "$RESULTS/run.json" "$LABEL" "$(git -C "$KIT/core" rev-parse HEAD)" "$(tests_hash)" \
    "$(RUN_LABEL= node "$KIT/browser/support/run-label.js")" "$checksum" "$*"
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

# After a variant: the hosts and settings of the default again. In a subshell, as common.sh sets them.
restore_default() {
  [ "$VARIANT" = default ] && return
  step "Building the default variant again"
  if ! (VARIANT=default && . "$KIT/lib/common.sh" && deploy) > "$RESULTS/restore.log" 2>&1; then
    echo "The default variant could not be built again, see $RESULTS/restore.log; run make deploy" >&2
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
# browser/playwright.config.js, in three workers. Each project logs its users in and puts them
# into its workspace itself. Log, HTML report, results.json and blob report go to results/<time>/.
# With HEADED set, the test list also goes to the terminal, so one sees which test the browser shows.
run_tests() {
  LABEL=$(node "$KIT/browser/support/run-label.js")
  write_run_json "${variant_argument[@]}" "$@"
  echo "Run: $LABEL"
  if (set -o pipefail; (cd "$KIT/browser" && REPORT_DIR=$RESULTS RUN_LABEL=$LABEL \
      npx playwright test --pass-with-no-tests "$@") 2>&1 | log_tests "$RESULTS/tests.log"); then
    echo "PASS  $(summary "$RESULTS/tests.log")"
  else
    failed=1
    echo "FAIL  $(summary "$RESULTS/tests.log")"
    grep -E '^\s+✘' "$RESULTS/tests.log" | head -15
  fi
}

log_tests() {
  if [ -n "$HEADED" ]; then
    tee "$1"
  else
    cat > "$1"
  fi
}

summary() {
  grep -E '^\s+[0-9]+ (passed|failed|flaky|skipped|did not run)' "$1" | tr -s ' ' | paste -sd, -
}

# compare [run ...]: the summary in the terminal and the address of the comparison page for these runs; the page
# itself (lib/compare/) builds the comparison in the browser
run_compare() {
  local runs=() run
  if [ $# -eq 0 ]; then
    set -- "$(run_dir last 2)" "$(run_dir last)"
  fi
  for run in "$@"; do
    runs+=("$(run_dir "$run")")
  done
  node "$KIT/lib/compare-runs.mjs" "$RESULTS_URL" "${runs[@]}"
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
  echo "Show it: $RESULTS_URL/$(basename "$out")/"
}

# clean [name ...]: removes everything in results/ except the named runs, comparisons and reports
run_clean() {
  local keep=" $* " entry
  for entry in "$KIT"/results/*; do
    [ -e "$entry" ] || continue
    case "$keep" in *" $(basename "$entry") "*) continue ;; esac
    rm -rf "$entry"
  done
  echo "results/: $(ls "$KIT/results" | wc -l) entries, $(du -sh "$KIT/results" | cut -f1)"
}

# After each command: keeps one run per scenario, the newest finished run of all tests (no arguments) of each core
# commit in core.lock or tested since core.lock changed, and the runs that have not finished; of the runs with arguments (GREP, PROJECT, ...) the newest KEEP_RUNS
# (default 3); the newest merged report, the runs by hand and the setup logs. Removes the rest. CLEAN=no switches it
# off.
auto_clean() {
  [ "${CLEAN:-yes}" = no ] && return
  local names partial=0 seen=" " dir core mutation=no
  names=$(cd "$KIT/results" && ls -d setup-*.log manual 2>/dev/null; ls -d report-* 2>/dev/null | tail -1)
  for dir in $(ls -d "$KIT"/results/20[0-9][0-9]-* 2>/dev/null | sort -r); do
    if grep -q '"finished": false' "$dir/progress.json" 2>/dev/null; then
      names+=" $(basename "$dir")"
      continue
    fi
    # The newest mutation run has no tests.json, only its logs
    if [ -f "$dir/mutation-php.log" ] && [ $mutation = no ]; then
      mutation=yes
      names+=" $(basename "$dir")"
      continue
    fi
    [ -f "$dir/tests.json" ] || continue
    if [ -n "$(json_field "$dir" arguments)" ]; then
      partial=$((partial + 1))
      [ $partial -le "${KEEP_RUNS:-3}" ] && names+=" $(basename "$dir")"
      continue
    fi
    core=$(json_field "$dir" core)
    # A state that core.lock no longer names. A run newer than core.lock stays: it may be of the next patch sets,
    # tested before core.lock names them.
    if [[ "$BASE $TIP $CHAIN" != *"$core"* ]] && [ ! "$dir/run.json" -nt "$KIT/core.lock" ]; then
      continue
    fi
    case "$seen" in *" $core "*) continue ;; esac
    seen+="$core "
    names+=" $(basename "$dir")"
  done
  run_clean $names
}

case "${1:-all}" in
  all) shift; new_results; trap restore_default EXIT; run_deploy; run_tests "$@" ;;
  deploy) new_results; run_deploy ;;
  tests) shift; new_results; run_tests "$@" ;;
  mutation) new_results; "$KIT/mutation/run.sh" "${2:-2}" "$RESULTS" || failed=1 ;;
  compare) shift; run_compare "$@"; auto_clean; exit 0 ;;
  report) shift; run_report "$@"; auto_clean; exit 0 ;;
  last-run) run_dir last; exit 0 ;;
  clean) shift; run_clean "$@"; exit 0 ;;
  show) mkdir -p "$KIT/results"; echo "$RESULTS_URL/"; exit 0 ;;
  *) sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
auto_clean
echo "Logs: $RESULTS"
exit $failed
