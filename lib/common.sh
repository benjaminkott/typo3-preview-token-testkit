# Shared by setup.sh, run-tests.sh and mutation/run.sh.
#
# The test instance is the DDEV project of this folder. Its two host names follow from the project name:
# the backend (also the cookie site) and a second host, which the backend session cookie does not reach.

KIT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
PROJECT=$(sed -n 's/^name: *//p' "$KIT/.ddev/config.yaml")
export BACKEND_HOST=$PROJECT.ddev.site
export TOKEN_HOST=site-b.$PROJECT.ddev.site
export BACKEND_URL=https://$BACKEND_HOST
export TOKEN_SITE_URL=https://$TOKEN_HOST
# npx prints notices of npm on each call otherwise
export npm_config_loglevel=error

step() {
  echo "→ $*"
}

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
    typo3 cache:flush
}

# write_site <identifier> <root page> <host>
write_site() {
  mkdir -p "$KIT/build/config/sites/$1"
  sed "s|@NAME@|$1|; s|@ROOT@|$2|; s|@HOST@|$3|" "$KIT/lib/site.yaml" > "$KIT/build/config/sites/$1/config.yaml"
}
