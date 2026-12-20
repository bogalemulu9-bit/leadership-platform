#!/usr/bin/env bash
# Set up the Bank Leadership Platform on your own Mac or Linux PC, in one command:
#   bash scripts/setup-local.sh            (add --demo to also load the Demo Bank)
# Needs: Node.js 22 and PostgreSQL 16 installed and running. See LOCAL-SETUP.md.
set -euo pipefail
cd "$(dirname "$0")/.."
DEMO=0; [ "${1:-}" = "--demo" ] && DEMO=1
step() { printf '\n\033[1;34m== %s\033[0m\n' "$1"; }
ok()   { printf '  \033[32mOK\033[0m  %s\n' "$1"; }
die()  { printf '\n\033[31mStopped: %s\033[0m\n' "$1" >&2; exit 1; }

step "1/5 Checking Node.js and PostgreSQL"
command -v node >/dev/null || die "Node.js is not installed. Install Node.js 22 LTS from https://nodejs.org"
major=$(node -p 'process.versions.node.split(".")[0]')
[ "$major" -ge 22 ] || die "Node.js $major found; version 22 or newer is needed"
ok "Node.js $(node -v)"
command -v psql >/dev/null || die "psql was not found. Install PostgreSQL 16 (Mac: brew install postgresql@16; Ubuntu: sudo apt install postgresql)"
ok "$(psql --version)"

step "2/5 Creating the database (user blp, databases blp and blp_test)"
# The PostgreSQL admin is "postgres" on Linux and on the PostgreSQL installer; on Homebrew it is your own user.
if psql -U postgres -d postgres -c 'select 1' >/dev/null 2>&1; then ADMIN=(psql -U postgres -d postgres)
elif sudo -n -u postgres psql -d postgres -c 'select 1' >/dev/null 2>&1; then ADMIN=(sudo -u postgres psql -d postgres)
elif psql -d postgres -c 'select 1' >/dev/null 2>&1; then ADMIN=(psql -d postgres)
else
  echo "  Enter the PostgreSQL admin (postgres) password if asked."
  ADMIN=(psql -U postgres -h localhost -d postgres)
fi
"${ADMIN[@]}" -v ON_ERROR_STOP=1 -q -f database/local-init.sql >/dev/null || die "could not create the database. Is PostgreSQL running?"
ok "database ready"

step "3/5 Settings files"
if [ ! -f backend/.env ]; then
  jwt=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
  key=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
  sed -e "s#^JWT_ACCESS_SECRET=.*#JWT_ACCESS_SECRET=$jwt#" -e "s#^\# SECRETS_KEY=.*#SECRETS_KEY=$key#" backend/.env.example > backend/.env
  ok "backend/.env made (with new random secrets)"
else
  ok "backend/.env already there: kept"
fi
if [ ! -f frontend/.env ]; then
  echo "EXPO_PUBLIC_API_URL=http://localhost:4000" > frontend/.env
  ok "frontend/.env made"
else
  ok "frontend/.env already there: kept"
fi

step "4/5 Installing packages (a few minutes the first time)"
npm install --no-audit --no-fund

step "5/5 Database tables and the first accounts"
npm run -s db:migrate
npm run -s db:seed
[ "$DEMO" = 1 ] && npm run -s db:demo

set -a; . backend/.env; set +a
cat <<MSG

Done. Start the platform with two terminals in this folder:

  Terminal 1 (backend, http://localhost:4000):   npm run dev
  Terminal 2 (frontend, opens in the browser):    npm run dev:frontend   then press w

Sign in as Super Admin:  $SUPER_ADMIN_EMAIL  /  $SUPER_ADMIN_PASSWORD
$( [ "$DEMO" = 1 ] && echo "Demo Bank users:         regional.director@demo.bank (and other roles)  /  Welcome2026" )

Run the tests:            npm test
MSG
