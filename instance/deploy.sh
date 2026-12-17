#!/bin/bash
# Builds the mini site in the test instance (build/), always in the same state. Run it again at any time:
# it replaces its own records only. Reads the host names from .env (setup.sh).
set -e
K=$(cd "$(dirname "$0")/.." && pwd)
. "$K/lib/env.sh"
: "${BACKEND_HOST:?run setup.sh first}" "${TOKEN_HOST:?run setup.sh first}"
[ -f "$K/build/config/system/settings.php" ] || { echo "No test instance in build/, run setup.sh first."; exit 1; }
site(){ mkdir -p "$K/build/config/sites/$1"; sed "s|@NAME@|$1|;s|@ROOT@|$2|;s|@HOST@|$3|" "$K/instance/site.yaml.tpl" > "$K/build/config/sites/$1/config.yaml"; }
site mini-token 9200 "$TOKEN_HOST"
site mini-cookie 9300 "$BACKEND_HOST"
typo3 cache:flush
typo3 extension:setup -q
typo3 preview:minisite "$@"
typo3 cache:flush
echo "Backend:     https://$BACKEND_HOST/typo3/"
echo "Token site:  https://$TOKEN_HOST/mini/"
echo "Cookie site: https://$BACKEND_HOST/mini/"
