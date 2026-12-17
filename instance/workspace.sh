#!/bin/bash
# Puts a user of the mini site into a workspace: ./workspace.sh mini-editor 9200 (back with 0).
set -e
. "$(cd "$(dirname "$0")/.." && pwd)/lib/env.sh"
typo3 preview:minisite:workspace "$@"
