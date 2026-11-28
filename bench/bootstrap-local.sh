#!/usr/bin/env bash
# Start a throwaway LOCAL Flagsmith (Docker) and create an admin user. Prints the lines to export.
# Nothing here touches a real account. Stop it with: docker compose -f .local/docker-compose.yml down -v
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd); D="$ROOT/.local"; mkdir -p "$D"
[ -f "$D/docker-compose.yml" ] || curl -fsSL -o "$D/docker-compose.yml" https://raw.githubusercontent.com/Flagsmith/flagsmith/main/docker-compose.yml
for img in postgres:15.5-alpine docker.flagsmith.com/flagsmith/flagsmith:latest; do   # image pulls sometimes reset: retry
  for i in 1 2 3 4 5; do docker pull -q "$img" >/dev/null 2>&1 && break || sleep 4; done
done
docker compose -f "$D/docker-compose.yml" up -d >/dev/null
for i in $(seq 1 60); do [ "$(curl -s -o /dev/null -w '%{http_code}' -m 3 localhost:8000/health/liveness/)" = 200 ] && break; sleep 5; done
PW="fx-$(openssl rand -hex 6)"
curl -sf -X POST localhost:8000/api/v1/auth/users/ -H 'Content-Type: application/json' \
  -d "{\"email\":\"fx@example.com\",\"first_name\":\"fx\",\"last_name\":\"fx\",\"password\":\"$PW\",\"re_password\":\"$PW\",\"superuser\":true}" >/dev/null \
  || { echo "an admin already exists (this script only bootstraps a fresh instance); log in at http://localhost:8000"; exit 1; }
TOKEN=$(curl -s -X POST localhost:8000/api/v1/auth/login/ -H 'Content-Type: application/json' -d "{\"email\":\"fx@example.com\",\"password\":\"$PW\"}" | python3 -c 'import sys,json;print(json.load(sys.stdin)["key"])')
echo "$TOKEN" > "$D/token"; chmod 600 "$D/token"
echo "Flagsmith is up on http://localhost:8000 (admin fx@example.com / $PW)"
echo "export FX_BENCH_TOKEN=$TOKEN"
echo "export FLAGSMITH_API_URL=http://localhost:8000"
