#!/bin/sh
# Smoke test after every deploy or update. Run in /opt/blp:   sh deploy/smoke.sh
# Reads DOMAIN, SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD from .env. Changes nothing.
set -u
cd "$(dirname "$0")/.." || exit 1
. ./.env 2>/dev/null
BASE="${1:-https://${DOMAIN:-localhost}}"
pass=0; fail=0
ok()  { echo "  PASS  $1"; pass=$((pass+1)); }
bad() { echo "  FAIL  $1"; fail=$((fail+1)); }
check() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (got: $2)"; fi; }

echo "Checking $BASE"
health=$(curl -fsS --max-time 15 "$BASE/api/health" 2>/dev/null)
case "$health" in *'"ok":true'*) ok "API and database answer: $health" ;; *) bad "API health: ${health:-no answer}" ;; esac
failed=$(echo "$health" | grep -o '"failedToday":[0-9]*' | grep -o '[0-9]*$')
[ "${failed:-0}" -eq 0 ] || { echo "FAIL: $failed failed jobs today"; fail=$((fail+1)); }
check "HTTPS certificate valid" "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "$BASE/" 2>/dev/null)" "200"
case "$(curl -fsS --max-time 15 "$BASE/" 2>/dev/null)" in *'<div id="root"'*) ok "App page is served" ;; *) bad "App page not served" ;; esac
check "Letter check page works" "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "$BASE/v/TEST-0000")" "404"
code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 -X POST "$BASE/api/v1/auth/login" -H 'content-type: application/json' -d '{"email":"nobody@example.com","password":"wrong-password"}')
check "Sign-in rejects a wrong password" "$code" "401"
if [ -n "${SUPER_ADMIN_EMAIL:-}" ] && [ -n "${SUPER_ADMIN_PASSWORD:-}" ]; then
  tok=$(printf '{"email":"%s","password":"%s"}' "$SUPER_ADMIN_EMAIL" "$SUPER_ADMIN_PASSWORD" \
    | curl -fsS --max-time 15 -X POST "$BASE/api/v1/auth/login" -H 'content-type: application/json' --data-binary @- 2>/dev/null \
    | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')
  if [ -n "$tok" ]; then
    ok "Super Admin can sign in"
    banks=$(curl -fsS --max-time 15 "$BASE/api/v1/platform/banks" -H "authorization: Bearer $tok" | grep -o '"id"' | wc -l)
    ok "Banks on the platform: $banks"
  else
    bad "Super Admin sign-in (if you changed the password in the app, this check is expected to fail)"
  fi
fi
docker compose ps --format '{{.Name}} {{.State}}' 2>/dev/null | while read n s; do [ "$s" = "running" ] && echo "  PASS  container $n running" || echo "  FAIL  container $n is $s"; done
echo "Done: $pass passed, $fail failed."
[ "$fail" -eq 0 ]
