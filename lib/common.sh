# Shared by lib/setup.sh, lib/run.sh and mutation/run.sh, which the Makefile calls.
#
# The test instance is the DDEV project of this folder. Its two host names follow from the project name:
# the backend (also the cookie site) and a second host, which the backend session cookie does not reach.

KIT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
PROJECT=$(sed -n 's/^name: *//p' "$KIT/.ddev/config.yaml")
export BACKEND_HOST=$PROJECT.ddev.site
export TOKEN_HOST=site-b.$PROJECT.ddev.site
export BACKEND_URL=https://$BACKEND_HOST
export TOKEN_SITE_URL=https://$TOKEN_HOST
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
NODE_VARIABLES=(BACKEND_URL TOKEN_SITE_URL MINI_PASSWORD RUN_LABEL REPORT_DIR WORKERS SLOWMO npm_config_loglevel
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

# Runs bin/typo3 of the test instance
typo3() {
  (cd "$KIT" && ddev exec -d /var/www/html/build vendor/bin/typo3 "$@")
}

# Builds the mini site again, always in the same state. Arguments go to preview:minisite.
deploy() {
  write_site mini-token 9200 "$TOKEN_HOST" &&
    write_site mini-cookie 9300 "$BACKEND_HOST" &&
    typo3 cache:flush &&
    typo3 extension:setup -q &&
    typo3 preview:minisite "$@" &&
    typo3 cache:flush &&
    wait_until_ready
}

# Before the tests: the instance has to answer as expected, which also builds the caches again. Once, right
# after a core was linked, a request found build/vendor/typo3/cms-core missing and PHP answered with an error page
# and status 200. So this waits until the backend shows its login form, the site shows a visible page and hides
# the hidden one, at most 90 seconds.
wait_until_ready() {
  local end=$((SECONDS + 90)) login visible hidden
  while :; do
    login=$(curl -sk --max-time 60 "$BACKEND_URL/typo3/" | grep -c t3-login-submit)
    visible=$(curl -sk --max-time 60 "$TOKEN_SITE_URL/mini/pages/visible" | grep -c "Text of Visible")
    hidden=$(curl -sk --max-time 60 -o /dev/null -w "%{http_code}" "$TOKEN_SITE_URL/mini/pages/hidden")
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
