#!/bin/bash
set -eu
if command -v docker >/dev/null && docker info >/dev/null 2>&1; then
 docker compose up -d --wait postgres
 docker compose exec -T postgres psql -U flowpilot -Atc "select 1 from pg_database where datname='flowpilot_test'" | grep -q 1 || docker compose exec -T postgres createdb -U flowpilot flowpilot_test
else
 mkdir -p .local
 export PGHOST=127.0.0.1 PGPORT=55432 PGUSER=flowpilot PGPASSWORD=flowpilot PGDATABASE=postgres
 dir="$PWD/.local/postgres"
 test -e "$dir/PG_VERSION" || initdb -U flowpilot --encoding=UTF8 --locale=C --auth-host=scram-sha-256 --auth-local=trust --pwfile=<(echo flowpilot) -D "$dir"
 pg_ctl -D "$dir" status >/dev/null || pg_ctl -D "$dir" -l "$PWD/.local/server.log" -o "-p 55432 -h 127.0.0.1" -w start
 for db in flowpilot flowpilot_test; do
 psql -Atc "select 1 from pg_database where datname='$db'" | grep -q 1 || createdb "$db"
 done
fi
