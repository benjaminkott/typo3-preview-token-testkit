#!/bin/bash
# Runs all tests against several core checkouts and compares the runs:
#
#   lib/versions.sh ../typo3-core ../typo3-core-first ../typo3-core-base [-- <options of playwright test>]
#
# For each checkout it takes the newest run in results/ with the same core commit, the same tests (tests_hash in
# lib/common.sh) and the same options. Only a checkout without one is linked (lib/setup.sh), gets the mini site
# and runs all tests. RERUN names checkouts to run again anyway, separated by spaces, or "all". If a checkout was
# linked, the first one is linked again at the end. One comparison page shows all runs side by side.
set -e
. "$(dirname "$0")/common.sh"

cores=()
while [ $# -gt 0 ] && [ "$1" != -- ]; do
  cores+=("$1")
  shift
done
[ "$1" = -- ] && shift
if [ ${#cores[@]} -lt 2 ]; then
  echo "Name at least two core checkouts: make versions CORES=\"../typo3-core ../typo3-core-base\""
  exit 2
fi
mkdir -p "$KIT/results"

# The checkouts of RERUN, as resolved paths
rerun=" "
for core in ${RERUN:-}; do
  [ "$core" = all ] && rerun=all && break
  rerun+="$(cd "$core" && pwd -P) "
done

runs=()
linked=no
for core in "${cores[@]}"; do
  path=$(cd "$core" && pwd -P)
  commit=$(git -C "$path" rev-parse HEAD)
  if [ "$rerun" != all ] && [[ "$rerun" != *" $path "* ]] && run=$(find_run "$commit" "$@"); then
    step "$core (${commit:0:7}): run $(basename "$run") fits, so it is taken (RERUN=\"$core\" runs it again)"
    runs+=("$run")
    continue
  fi
  step "Linking $core (${commit:0:7})"
  "$KIT/lib/setup.sh" "$core" > "$KIT/results/setup-$(basename "$core").log" 2>&1 \
    || { tail -20 "$KIT/results/setup-$(basename "$core").log"; exit 1; }
  linked=yes
  # A failed test must not stop the other checkouts
  CLEAN=no "$KIT/lib/run.sh" all "$@" || true
  runs+=("$(cd "$KIT" && "$KIT/lib/run.sh" last-run)")
done
if [ $linked = yes ] && [ "$(readlink "$KIT/core")" != "$(cd "${cores[0]}" && pwd -P)" ]; then
  step "Linking ${cores[0]} again"
  "$KIT/lib/setup.sh" "${cores[0]}" > "$KIT/results/setup-$(basename "${cores[0]}").log" 2>&1
fi
"$KIT/lib/run.sh" compare "${runs[@]}"
