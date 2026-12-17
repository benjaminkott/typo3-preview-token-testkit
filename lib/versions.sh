#!/bin/bash
# Runs all tests against several core checkouts, one after the other, and compares the runs:
#
#   lib/versions.sh ../typo3-core ../typo3-core-first ../typo3-core-base [-- <options of playwright test>]
#
# For each checkout: link it (lib/setup.sh), build the mini site, run all tests. At the end the first
# checkout is linked again, and one comparison page shows all runs side by side. The old runs are
# removed only after the comparison, which keeps its runs.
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
runs=()
for core in "${cores[@]}"; do
  step "Linking $core"
  "$KIT/lib/setup.sh" "$core" > "$KIT/results/setup-$(basename "$core").log" 2>&1 \
    || { tail -20 "$KIT/results/setup-$(basename "$core").log"; exit 1; }
  # A failed test must not stop the other checkouts
  CLEAN=no "$KIT/lib/run.sh" all "$@" || true
  runs+=("$(cd "$KIT" && "$KIT/lib/run.sh" last-run)")
done
step "Linking ${cores[0]} again"
"$KIT/lib/setup.sh" "${cores[0]}" > "$KIT/results/setup-$(basename "${cores[0]}").log" 2>&1
"$KIT/lib/run.sh" compare "${runs[@]}"
