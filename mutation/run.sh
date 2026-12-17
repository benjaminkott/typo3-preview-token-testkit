#!/bin/bash
# Removes each guard of the chain in copies of core/ and runs the tests that belong to it:
#
#   mutation/run.sh [copies] [folder for the logs]
#
# The copies get their own vendor/ and Build/node_modules, so nothing is written into the checkout.
# MUTATION_FILTER   only mutations with one of these texts in their name, separated by commas
# MUTATION_DIR      folder for the copies, default ~/.cache/typo3-preview-token-testkit
# KEEP_COPIES       keep the copies at the end
# RUNTESTS_ARGS     options for runTests.sh, for example "-b docker"
#
# The exit code is 1 if a guard is not covered or a mutation does not fit the code any more.
set -e
. "$(dirname "$0")/../lib/common.sh"

COPIES=${1:-2}
LOGS=${2:-$KIT/results/mutation-$(date +%Y-%m-%d-%H%M%S)}
DIR=${MUTATION_DIR:-$HOME/.cache/typo3-preview-token-testkit}
FILTER=()
if [ -n "$MUTATION_FILTER" ]; then
  FILTER=("--only=$MUTATION_FILTER")
fi
mkdir -p "$LOGS"

# runtests <copy> <arguments of runTests.sh>
runtests() {
  local copy=$1
  shift
  (cd "$copy" && CI=true ./Build/Scripts/runTests.sh $RUNTESTS_ARGS "$@")
}

step "Copy 1 of core/ to $DIR/1, with composer install and npm ci"
mkdir -p "$DIR/1"
rsync -a --delete --exclude .git --exclude .vscode --exclude vendor --exclude Build/node_modules \
  --exclude typo3temp --exclude typo3conf "$(cd -P "$KIT/core" && pwd)/" "$DIR/1/"
runtests "$DIR/1" -s composer -- install --no-progress --no-interaction > "$LOGS/copy-composer.log" 2>&1
runtests "$DIR/1" -s npm -- ci > "$LOGS/copy-npm.log" 2>&1
COPY_LIST=("$DIR/1")
for i in $(seq 2 "$COPIES"); do
  step "Copy $i"
  rsync -a --delete "$DIR/1/" "$DIR/$i/"
  COPY_LIST+=("$DIR/$i")
done

command node "$KIT/mutation/mutate.mjs" php "${COPY_LIST[@]}" "${FILTER[@]}" | tee "$LOGS/mutation-php.log"
command node "$KIT/mutation/mutate.mjs" js "${COPY_LIST[@]}" "${FILTER[@]}" | tee "$LOGS/mutation-js.log"

if [ -z "$KEEP_COPIES" ]; then
  rm -rf "${COPY_LIST[@]}"
fi
! grep -qE '^(SURVIVED|CRASH|NOT APPLIED|NO BUILD)' "$LOGS"/mutation-*.log
