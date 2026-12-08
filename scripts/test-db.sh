#!/usr/bin/env bash
# Applies every migration + the seed (twice, to prove it is idempotent) to a throwaway
# local Postgres, then runs supabase/tests/rls.test.sql. Never touches your Supabase project.
# Needs PostgreSQL 15+ server binaries (initdb, pg_ctl, postgres, psql).
set -euo pipefail
cd "$(dirname "$0")/.."

PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)}"
[ -n "$PG_BIN" ] && export PATH="$PG_BIN:$PATH"
command -v initdb >/dev/null || { echo "initdb not found. Install PostgreSQL 15+ or set PG_BIN." >&2; exit 1; }

TMP="$(mktemp -d)"
PORT="${PG_TEST_PORT:-54329}"

# initdb refuses to run as root, so drop to the postgres user when needed.
run() { if [ "$(id -u)" = "0" ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
[ "$(id -u)" = "0" ] && chown postgres "$TMP"

cleanup() { run pg_ctl -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT

run initdb -D "$TMP/data" -U postgres --auth=trust >/dev/null
run pg_ctl -D "$TMP/data" -l "$TMP/postgres.log" -o "-k $TMP -c listen_addresses='' -c wal_level=logical -p $PORT" -w start >/dev/null

psql_run() { psql -h "$TMP" -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -X "$@"; }
psql_run -d postgres -c 'create database leadportal_test'

FILES=(supabase/tests/_supabase_stubs.sql supabase/migrations/*.sql supabase/seed.sql supabase/seed.sql supabase/tests/rls.test.sql)
for f in "${FILES[@]}"; do
  echo "→ $f"
  psql_run -d leadportal_test -f "$f"
done
