#!/usr/bin/env bash
set -euo pipefail
: "${1:?Provide a backup archive}" "${2:?Provide a new database name starting with restore_}"
[[ "$2" =~ ^restore_[a-z0-9_]+$ ]] || exit 2
# createdb refuses to overwrite any existing database. Restore in one transaction.
createdb "$2"
gpg --batch --decrypt "$1" |
  pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname="$2"
psql -X -v ON_ERROR_STOP=1 -d "$2" -c "SELECT count(*) AS restored_profiles FROM assisted_users;"
