#!/bin/bash
# Puts a user of the mini site into a workspace: ./workspace.sh mini-editor 9200 (back with 0).
# Uses TYPO3_ROOT and TYPO3_CLI like deploy.sh.
set -e
: "${TYPO3_ROOT:?set TYPO3_ROOT}"
cd "$TYPO3_ROOT" && ${TYPO3_CLI:-php bin/typo3} preview:minisite:workspace "$@"
