#!/bin/bash
# Links a TYPO3 core checkout and builds the test instance of the kit from it:
#
#   ./setup.sh ../typo3-core
#
# The checkout only provides the code. Nothing is written there: DDEV mounts it read-only, and the
# instance with its packages, configuration and database lives in build/ of this folder.
#
# - links the checkout as core/,
# - compares it with core.lock and says how to get that state,
# - writes build/composer.json: the system extensions from core/, the other packages in the versions of
#   its composer.lock, and the test extension,
# - starts DDEV with the PHP version of the core, runs composer and, the first time, bin/typo3 setup,
# - writes the host names to .env and installs Playwright.
#
# Run it again after the checkout changed.
set -e
K=$(cd "$(dirname "$0")" && pwd)
[ -n "$1" ] || { sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
P=$(cd "$1" && pwd -P)
[ -x "$P/Build/Scripts/runTests.sh" ] && [ -f "$P/composer.lock" ] || { echo "Not a TYPO3 core checkout: $P"; exit 1; }
command -v ddev > /dev/null || { echo "DDEV is missing: https://ddev.com"; exit 1; }
. "$K/core.lock"
step(){ echo "→ $*"; }

HEAD=$(git -C "$P" rev-parse HEAD)
if [ "$HEAD" = "$TIP" ]; then echo "Core: the state of core.lock"
else
  echo "Warning: the checkout is not the state of core.lock, so the mutations and the results in the README may not fit."
  echo "Get that state in the checkout with:"
  echo "  git -C $P fetch $GERRIT $TIP_REF && git -C $P checkout --detach $TIP"
fi

ln -sfn "$P" "$K/core"
php=$(sed -n 's/^PHP_VERSION="\([0-9.]*\)".*/\1/p' "$P/Build/Scripts/runTests.sh" | head -1)
cat > "$K/.ddev/config.core.yaml" <<YAML
# Written by setup.sh: the PHP version of the linked core
php_version: "$php"
YAML
cat > "$K/.ddev/docker-compose.core.yaml" <<YAML
# Written by setup.sh: the linked core checkout, read-only and at the same path as on the host, so the
# link core/ works in the container too
services:
  web:
    volumes:
      - type: bind
        source: $P
        target: $P
        read_only: true
YAML

step "build/composer.json"
python3 -I "$K/lib/composer.py" "$K"
N=$(sed -n 's/^name:[[:space:]]*//p' "$K/.ddev/config.yaml")
BACKEND_HOST=$N.ddev.site; TOKEN_HOST=site-b.$N.ddev.site
step "Starting DDEV (PHP $php)"
(cd "$K" && ddev restart > /dev/null)
step "composer update"
(cd "$K" && rm -rf build/var/cache && ddev composer update --no-interaction --no-progress -q)

[ -f "$K/.env" ] && ADMIN_PASSWORD=$(sed -n "s/^ADMIN_PASSWORD='\(.*\)'$/\1/p" "$K/.env")
if [ ! -f "$K/build/config/system/settings.php" ]; then
  ADMIN_PASSWORD=Kit-$(openssl rand -hex 6)-1a!
  step "bin/typo3 setup"
  (cd "$K" && ddev exec -d /var/www/html/build vendor/bin/typo3 setup --driver=mysqli --host=db --port=3306 \
    --username=db --password=db --dbname=db --admin-username=admin --admin-user-password="$ADMIN_PASSWORD" \
    --admin-email=admin@example.com --project-name="Preview token test kit" --server-type=apache \
    --force --no-interaction > /dev/null)
  hosts=$(printf '%s|%s' "$BACKEND_HOST" "$TOKEN_HOST" | sed 's/[.]/\\./g')
  cat > "$K/build/config/system/additional.php" <<PHP
<?php

// Written by setup.sh of the preview token test kit

declare(strict_types=1);

\$GLOBALS['TYPO3_CONF_VARS']['SYS']['trustedHostsPattern'] = '$hosts';
\$GLOBALS['TYPO3_CONF_VARS']['SYS']['displayErrors'] = 1;
\$GLOBALS['TYPO3_CONF_VARS']['SYS']['devIPmask'] = '*';
PHP
fi
(cd "$K" && ddev exec -d /var/www/html/build vendor/bin/typo3 extension:setup -q && ddev exec -d /var/www/html/build vendor/bin/typo3 cache:flush > /dev/null)

cat > "$K/.env" <<ENV
# Written by setup.sh
BACKEND_HOST='$BACKEND_HOST'
TOKEN_HOST='$TOKEN_HOST'
BACKEND_URL='https://$BACKEND_HOST'
TOKEN_SITE_URL='https://$TOKEN_HOST'
ADMIN_PASSWORD='$ADMIN_PASSWORD'
ENV
echo "Linked core -> $P"
echo "Backend: https://$BACKEND_HOST/typo3/ (admin, password $ADMIN_PASSWORD, also in .env)"

step "Installing Playwright"
(cd "$K/browser" && npm install --no-audit --no-fund --silent && npx playwright install chromium > /dev/null)
echo "Done. Next: ./run-tests.sh"
