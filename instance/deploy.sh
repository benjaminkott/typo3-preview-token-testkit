#!/bin/bash
# Builds the mini site in a TYPO3 instance, always in the same state. Run it again at any time:
# it replaces its own records only.
#
#   TYPO3_ROOT=/path/to/instance BACKEND_HOST=typo3.example TOKEN_HOST=site-b.typo3.example ./deploy.sh
#
# TYPO3_ROOT   Instance with typo3conf/ (a TYPO3 core checkout used as instance, not a Composer project).
# BACKEND_HOST Host of the backend. The cookie site runs here too.
# TOKEN_HOST   Second host of the same instance, which the backend session cookie does not reach.
# TYPO3_CLI    How to run bin/typo3 in the instance, default "php bin/typo3". For DDEV for example:
#              TYPO3_CLI="ddev exec php bin/typo3"
set -e
D=$(cd "$(dirname "$0")" && pwd)
: "${TYPO3_ROOT:?set TYPO3_ROOT}" "${BACKEND_HOST:?set BACKEND_HOST}" "${TOKEN_HOST:?set TOKEN_HOST}"
TYPO3_CLI=${TYPO3_CLI:-php bin/typo3}
[ -d "$TYPO3_ROOT/typo3conf" ] || { echo "No TYPO3 instance with typo3conf/: $TYPO3_ROOT"; exit 1; }
typo3(){ (cd "$TYPO3_ROOT" && $TYPO3_CLI "$@"); }
rm -rf "$TYPO3_ROOT/typo3conf/ext/preview_token_forms"
mkdir -p "$TYPO3_ROOT/typo3conf/ext"
cp -r "$D/../extension/preview_token_forms" "$TYPO3_ROOT/typo3conf/ext/"
site(){ mkdir -p "$TYPO3_ROOT/typo3conf/sites/$1"; sed "s|@NAME@|$1|;s|@ROOT@|$2|;s|@HOST@|$3|" "$D/site.yaml.tpl" > "$TYPO3_ROOT/typo3conf/sites/$1/config.yaml"; }
site mini-token 9200 "$TOKEN_HOST"
site mini-cookie 9300 "$BACKEND_HOST"
grep -q "'preview_token_forms'" "$TYPO3_ROOT/typo3conf/PackageStates.php" || typo3 extension:activate preview_token_forms > /dev/null
typo3 cache:flush
typo3 extension:setup -q
typo3 preview:minisite
typo3 cache:flush
echo "Backend:     https://$BACKEND_HOST/typo3/"
echo "Token site:  https://$TOKEN_HOST/mini/"
echo "Cookie site: https://$BACKEND_HOST/mini/"
