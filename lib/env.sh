# Reads .env of setup.sh (variables that are already set win) and defines typo3, which runs
# bin/typo3 of the test instance in DDEV.
_kit=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
if [ -f "$_kit/.env" ]; then
  while IFS='=' read -r _name _value; do
    case "$_name" in ''|\#*) continue ;; esac
    [ -n "${!_name}" ] || export "$_name=$(eval "printf %s $_value")"
  done < "$_kit/.env"
fi
typo3(){ (cd "$_kit" && ddev exec -d /var/www/html/build vendor/bin/typo3 "$@"); }
