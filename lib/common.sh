# Shared by lib/setup.sh, lib/run.sh and mutation/run.sh, which the Makefile calls.
#
# The test instance is the DDEV project of this folder. Its two host names follow from the project name:
# the backend (also the cookie site) and a second host, which the backend session cookie does not reach.

KIT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
PROJECT=$(sed -n 's/^name: *//p' "$KIT/.ddev/config.yaml")
export BACKEND_HOST=$PROJECT.ddev.site
export TOKEN_HOST=site-b.$PROJECT.ddev.site
# The token site on another registrable domain (.ddev/docker-compose.hosts.yaml), only inside the containers
FOREIGN_HOST=site.preview-token-kit.test
# A second website of the installation, which only the administrator may see, also only inside the containers
export OTHER_HOST=other.preview-token-kit.test
# A variant changes the host of the token site or the settings in lib/variants/<variant>.php. deploy() applies it,
# and after make test the default is built again.
export VARIANT=${VARIANT:-default}
case "$VARIANT" in
  default | cookie-name | cookie-domain | cookie-domain-sys) ;;
  cross-site | cross-site-fe-none | cross-site-be-lax | cross-site-be-none) TOKEN_HOST=$FOREIGN_HOST ;;
  *) echo "Unknown VARIANT $VARIANT, see make help" >&2; exit 2 ;;
esac
export BACKEND_URL=https://$BACKEND_HOST
export TOKEN_SITE_URL=https://$TOKEN_HOST
export OTHER_SITE_URL=https://$OTHER_HOST
# The browser of the tests: chromium, firefox or webkit. make setup installs those in ENGINES.
export ENGINE=${ENGINE:-chromium}
case "$ENGINE" in
  chromium | firefox | webkit) ;;
  *) echo "Unknown ENGINE $ENGINE, see make help" >&2; exit 2 ;;
esac
# results/ in the browser (.ddev/apache/results.conf)
export RESULTS_URL=https://results.$PROJECT.ddev.site
# npx prints notices of npm on each call otherwise
export npm_config_loglevel=error

step() {
  echo "→ $*"
}

# Node.js, npm and npx run in the web container of DDEV, in its Node.js version (.ddev/config.yaml), not in
# one installed on the host. make setup mounts this folder there at the same path as on the host, so paths and
# the current folder stay the same. Only the variables below go into the container.
NODE_VARIABLES=(VARIANT ENGINE BACKEND_URL TOKEN_SITE_URL OTHER_SITE_URL MINI_PASSWORD RUN_LABEL REPORT_DIR WORKERS SLOWMO npm_config_loglevel
  PLAYWRIGHT_HTML_OUTPUT_DIR PLAYWRIGHT_HTML_OPEN)
in_ddev() {
  local variables=() name
  for name in "${NODE_VARIABLES[@]}"; do
    [ -n "${!name+set}" ] && variables+=("$name=${!name}")
  done
  ddev exec --raw -d "$PWD" -- env "${variables[@]}" "$@"
}
node() { in_ddev node "$@"; }
npm() { in_ddev npm "$@"; }
npx() { in_ddev npx "$@"; }

# The state of the tests: a hash over what decides a result: the tests, the fixtures and helpers they use, the
# Playwright version and the test extension, which builds the mini site. Not over the reporter, the run label or
# the ways, which only name things. run.json keeps it, so a run fits a core only with the same tests.
TEST_FILES=(browser/tests browser/support/{fixtures,preview,windows,denial,env,visitor,instance,shown}.js
  browser/package-lock.json extension lib/variants lib/request-settings.php)
tests_hash() {
  (cd "$KIT" && find "${TEST_FILES[@]}" -type f -not -path '*/node_modules/*' -print0 | sort -z | xargs -0 sha256sum \
    | sha256sum | cut -c1-12)
}

# json_field <run folder> <field>: a text field of its run.json
json_field() {
  sed -n "s/^  \"$2\": \"\(.*\)\",\$/\1/p" "$1/run.json" 2>/dev/null
}

# run_key <run folder>: "<core commit> <tests> <arguments>" from its run.json, nothing for a run without results
# or one that has not finished (progress.json of the reporter)
run_key() {
  [ -f "$1/run.json" ] && [ -f "$1/tests.json" ] || return 0
  grep -q '"finished": false' "$1/progress.json" 2>/dev/null && return 0
  local field
  for field in core tests arguments; do
    json_field "$1" "$field"
  done | paste -sd' ' -
}

# find_run <core commit> [arguments of playwright test]: the newest run of this core with the current tests and
# these arguments, or status 1
find_run() {
  local key dir
  key="$1 $(tests_hash) ${*:2}"
  for dir in $(ls -d "$KIT"/results/20[0-9][0-9]-* 2>/dev/null | sort -r); do
    if [ "$(run_key "$dir")" = "$key" ]; then
      echo "$dir"
      return 0
    fi
  done
  return 1
}

# Runs bin/typo3 of the test instance
typo3() {
  (cd "$KIT" && ddev exec -d /var/www/html/build vendor/bin/typo3 "$@")
}

# Builds the mini site again, always in the same state. Arguments go to preview:minisite.
deploy() {
  write_settings &&
    write_site mini-token 9200 "$TOKEN_HOST" &&
    write_site mini-cookie 9300 "$BACKEND_HOST" &&
    write_site mini-other 9400 "$OTHER_HOST" &&
    empty_database &&
    typo3 cache:flush &&
    typo3 extension:setup -q &&
    typo3 preview:minisite "$@" &&
    typo3 cache:flush &&
    wait_until_ready
}

# A database without tables for the test of a missing table, see lib/request-settings.php
empty_database() {
  (cd "$KIT" && ddev mysql -e "CREATE DATABASE IF NOT EXISTS kit_empty; GRANT ALL ON kit_empty.* TO 'db'@'%'")
}

# The settings of the test instance, with those of the variant
write_settings() {
  local system=$KIT/build/config/system settings=$KIT/lib/variants/$VARIANT.php hosts
  hosts=$(echo "$BACKEND_HOST|site-b.$PROJECT.ddev.site|$FOREIGN_HOST|$OTHER_HOST" | sed 's/[.]/\\./g')
  cat > "$system/additional.php" <<PHP
<?php

// Written by the test kit (lib/common.sh)

declare(strict_types=1);

\$GLOBALS['TYPO3_CONF_VARS']['SYS']['trustedHostsPattern'] = '$hosts';
\$GLOBALS['TYPO3_CONF_VARS']['SYS']['displayErrors'] = 1;
\$GLOBALS['TYPO3_CONF_VARS']['SYS']['devIPmask'] = '*';
require dirname(__DIR__, 3) . '/lib/request-settings.php';
PHP
  if [ -f "$settings" ]; then
    sed "s/@BACKEND_HOST@/$BACKEND_HOST/" "$settings" | tail -n +2 >> "$system/additional.php"
    # declare() may only be the first statement of a file
    sed -i '0,/^declare/!{/^declare/d}' "$system/additional.php"
  fi
}

# Before the tests: the instance has to answer as expected, which also builds the caches again. Once, right
# after a core was linked, a request found build/vendor/typo3/cms-core missing and PHP answered with an error page
# and status 200. So this waits until the backend shows its login form, the site shows a visible page and hides
# the hidden one, at most 90 seconds.
wait_until_ready() {
  local end=$((SECONDS + 90)) login visible hidden
  while :; do
    login=$(in_ddev curl -sk --max-time 60 "$BACKEND_URL/typo3/" | grep -c t3-login-submit)
    visible=$(in_ddev curl -sk --max-time 60 "$TOKEN_SITE_URL/mini/pages/visible" | grep -c "Text of Visible")
    hidden=$(in_ddev curl -sk --max-time 60 -o /dev/null -w "%{http_code}" "$TOKEN_SITE_URL/mini/pages/hidden")
    if [ "$login" -gt 0 ] && [ "$visible" -gt 0 ] && [ "$hidden" = 404 ]; then
      return 0
    fi
    if [ $SECONDS -ge $end ]; then
      echo "The instance is not ready: login form $login, visible page $visible, hidden page $hidden" >&2
      return 1
    fi
    sleep 2
  done
}

# write_site <identifier> <root page> <host>
write_site() {
  mkdir -p "$KIT/build/config/sites/$1"
  sed "s|@NAME@|$1|; s|@ROOT@|$2|; s|@HOST@|$3|" "$KIT/lib/site.yaml" > "$KIT/build/config/sites/$1/config.yaml"
}
