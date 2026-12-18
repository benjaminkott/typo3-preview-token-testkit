#!/bin/bash
# Links a TYPO3 core checkout and builds the test instance from it. Called by make:
#
#   make setup CORE=../typo3-core
#
# The checkout only provides the code. Nothing is written there: DDEV mounts it read-only, and the
# instance lives in build/. Run the script again after the checkout changed.
set -eo pipefail
. "$(dirname "$0")/common.sh"
. "$KIT/core.lock"

if [ -z "$1" ]; then
  echo "Name the core checkout: make setup CORE=../typo3-core"
  exit 2
fi
CORE=$(cd "$1" && pwd -P)
if [ ! -x "$CORE/Build/Scripts/runTests.sh" ]; then
  echo "Not a TYPO3 core checkout: $CORE"
  exit 1
fi
if ! command -v ddev > /dev/null; then
  echo "DDEV is missing: https://ddev.com"
  exit 1
fi

# 1. Link the checkout and compare it with core.lock
ln -sfn "$CORE" "$KIT/core"
if [ "$(git -C "$CORE" rev-parse HEAD)" != "$TIP" ]; then
  echo "Warning: the checkout is not the state of core.lock, so the mutations and the results in the README may not fit."
  echo "Get that state with:"
  echo "  git -C $CORE fetch $GERRIT $TIP_REF && git -C $CORE checkout --detach $TIP"
fi

# 2. DDEV with the PHP version of the core, and the checkout read-only at the same path as on the host,
#    so the link core/ works in the container too. This folder is there at its host path as well, for Node.js
#    (lib/common.sh). The X11 socket of the host lets a headed Playwright run show its browser.
PHP=$(sed -n 's/^PHP_VERSION="\([0-9.]*\)".*/\1/p' "$CORE/Build/Scripts/runTests.sh" | head -1)
cat > "$KIT/.ddev/config.core.yaml" <<YAML
# Written by make setup
php_version: "$PHP"
YAML
X11=""
if [ -n "$DISPLAY" ] && [ -d /tmp/.X11-unix ]; then
  X11="
      - type: bind
        source: $(readlink -f /tmp/.X11-unix)
        target: /tmp/.X11-unix
    environment:
      - DISPLAY=$DISPLAY"
fi
cat > "$KIT/.ddev/docker-compose.core.yaml" <<YAML
# Written by make setup
services:
  web:
    volumes:
      - type: bind
        source: $CORE
        target: $CORE
        read_only: true
      - type: bind
        source: $KIT
        target: $KIT$X11
YAML
# Chromium of the Playwright version in browser/package.json, with the system packages it needs, in the image
PLAYWRIGHT=$(sed -n 's/.*"@playwright\/test": *"\([0-9.]*\)".*/\1/p' "$KIT/browser/package.json")
cat > "$KIT/.ddev/web-build/Dockerfile.playwright" <<DOCKERFILE
# Written by make setup
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright
RUN npx --yes playwright@$PLAYWRIGHT install --with-deps chromium && chmod -R a+rX /opt/ms-playwright
DOCKERFILE
# The output stays visible: the first start downloads the images and Chromium, which takes minutes
step "Starting DDEV with PHP $PHP and Playwright $PLAYWRIGHT"
(cd "$KIT" && ddev restart)

# 3. The packages: the system extensions of core/, the others in the versions of its composer.lock.
#    The output stays visible: the first time, composer downloads all packages.
step "composer update"
(cd "$KIT" && ddev exec php lib/composer.php)
rm -rf "$KIT/build/var/cache"
(cd "$KIT" && ddev composer update --no-interaction)

# 4. The first time, install TYPO3. setup needs an administrator; the mini site brings its own users,
#    so this one is removed again.
if [ ! -f "$KIT/build/config/system/settings.php" ]; then
  step "bin/typo3 setup"
  typo3 setup --driver=mysqli --host=db --port=3306 --username=db --password=db --dbname=db \
    --admin-username=kit-setup --admin-user-password="Kit-$RANDOM$RANDOM-1a!" --admin-email=admin@example.com \
    --project-name="Preview token test kit" --server-type=apache --force --no-interaction > /dev/null
  (cd "$KIT" && ddev mysql -e "DELETE FROM be_users WHERE username = 'kit-setup'")
  HOSTS=$(echo "$BACKEND_HOST|$TOKEN_HOST" | sed 's/[.]/\\./g')
  cat > "$KIT/build/config/system/additional.php" <<PHP
<?php

// Written by make setup

declare(strict_types=1);

\$GLOBALS['TYPO3_CONF_VARS']['SYS']['trustedHostsPattern'] = '$HOSTS';
\$GLOBALS['TYPO3_CONF_VARS']['SYS']['displayErrors'] = 1;
\$GLOBALS['TYPO3_CONF_VARS']['SYS']['devIPmask'] = '*';
PHP
fi

# 5. The mini site and the packages for the Playwright tests, in the container. The output of npm stays visible:
#    the first time, it downloads the packages.
step "Building the mini site"
deploy | grep -E 'Checksum|Warning'
step "npm install"
(cd "$KIT/browser" && npm install --no-audit --no-fund)

echo "Done. Backend: $BACKEND_URL/typo3/, user admin, editor, workspace-editor or mount-editor, password #Password1"
echo "Results: $RESULTS_URL/"
echo "Next: make test"
