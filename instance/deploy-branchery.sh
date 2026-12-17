#!/bin/bash
# deploy.sh for a worktree that the DDEV add-on Branchery made in the TYPO3 core project:
#   ./deploy-branchery.sh <worktree> [<core checkout>]
# The DDEV project needs site-b.<project> in additional_hostnames. Branchery then gives the
# worktree the address <worktree>-site-b.<project>.ddev.site.
set -e
W=${1:?name of the worktree}; R=$(cd "${2:-.}" && pwd); P=$(cd "$R" && ddev describe -j | python3 -c 'import json,sys; print(json.load(sys.stdin)["raw"]["name"])')
TYPO3_ROOT=$R/.worktrees/$W BACKEND_HOST=$W.$P.ddev.site TOKEN_HOST=$W-site-b.$P.ddev.site \
TYPO3_CLI="ddev exec -d /var/www/html/.worktrees/$W php bin/typo3" exec "$(dirname "$0")/deploy.sh"
