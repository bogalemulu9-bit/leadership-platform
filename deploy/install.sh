#!/usr/bin/env bash
# Install or update the Bank Leadership Platform on an Ubuntu VPS, in one command.
#
#   First time:   cd /opt/blp && sudo bash deploy/install.sh
#   Update:       unpack the new zip over /opt/blp (your .env stays), then run the same command.
#
# First time it asks for your domain and the Super Admin email and password, makes every secret itself,
# starts the database, the app and HTTPS, creates the Super Admin and checks everything.
# On an update it backs up the database first, rebuilds, and checks again. It never prints secrets.
#
# Without questions (for scripts): DOMAIN=leaders.yourbank.com SUPER_ADMIN_EMAIL=you@x.com SUPER_ADMIN_PASSWORD=... bash deploy/install.sh
set -euo pipefail
cd "$(dirname "$0")/.."

say()  { printf '\n\033[1;34m== %s\033[0m\n' "$1"; }
ok()   { printf '  \033[32mOK\033[0m  %s\n' "$1"; }
warn() { printf '  \033[33m!!\033[0m  %s\n' "$1"; }
die()  { printf '\n\033[31mStopped: %s\033[0m\n' "$1" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run it as root: sudo bash deploy/install.sh"
[ -f docker-compose.yml ] && [ -f Dockerfile ] || die "run it from the project folder (where docker-compose.yml is)"

# ---------------------------------------------------------------- 1. The server
say "1/7 Checking the server"
. /etc/os-release 2>/dev/null || true
[ "${ID:-}" = "ubuntu" ] || [ "${ID:-}" = "debian" ] || warn "Tested on Ubuntu 22.04/24.04. This is ${PRETTY_NAME:-unknown}; continuing."
cpus=$(nproc)
mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
disk_gb=$(df -Pk . | awk 'NR==2 {print int($4/1024/1024)}')
[ "$cpus" -ge 2 ] && ok "$cpus CPU cores" || warn "$cpus CPU core: 2 or more recommended (Hostinger KVM 2 or bigger)"
[ "$mem_mb" -ge 3500 ] && ok "$((mem_mb / 1024)) GB memory" || warn "$mem_mb MB memory: 4 GB recommended; the first build may be slow"
[ "$disk_gb" -ge 10 ] && ok "$disk_gb GB free disk" || die "only $disk_gb GB free disk; at least 10 GB is needed"
if [ "$mem_mb" -lt 3500 ] && ! grep -q . < <(swapon --show); then
  warn "adding 2 GB swap so the build does not run out of memory"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ---------------------------------------------------------------- 2. Docker
say "2/7 Docker"
if ! command -v docker >/dev/null 2>&1; then
  warn "Docker is not installed: installing it (about 2 minutes)"
  apt-get update -qq && apt-get install -y -qq curl ca-certificates >/dev/null
  _docker_sh=$(mktemp)
  curl -fsSL --max-time 60 https://get.docker.com -o "$_docker_sh"
  grep -q 'docker' "$_docker_sh" || die "Docker install script looks invalid; check https://get.docker.com"
  sh "$_docker_sh" >/dev/null
  rm -f "$_docker_sh"
fi
docker compose version >/dev/null 2>&1 || die "'docker compose' is missing. Install Docker again: curl -fsSL https://get.docker.com | sh"
systemctl enable --now docker >/dev/null 2>&1 || true
ok "$(docker --version)"
command -v curl >/dev/null 2>&1 || apt-get install -y -qq curl >/dev/null
command -v openssl >/dev/null 2>&1 || apt-get install -y -qq openssl >/dev/null

# ---------------------------------------------------------------- 3. Settings (.env)
say "3/7 Settings"
FIRST=0
if [ ! -f .env ]; then
  FIRST=1
  if [ -z "${DOMAIN:-}" ]; then
    read -rp "  Domain for the platform (for example leaders.yourbank.com): " DOMAIN
  fi
  DOMAIN=$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z' | sed 's#^https\?://##; s#/.*##')
  grep -Eq '^[a-z0-9-]+(\.[a-z0-9-]+)+$' <<<"$DOMAIN" || die "'$DOMAIN' is not a domain name"
  if [ -z "${SUPER_ADMIN_EMAIL:-}" ]; then read -rp "  Super Admin email (you): " SUPER_ADMIN_EMAIL; fi
  grep -Eq '^[^@ ]+@[^@ ]+\.[^@ ]+$' <<<"$SUPER_ADMIN_EMAIL" || die "'$SUPER_ADMIN_EMAIL' is not an email address"
  if [ -z "${SUPER_ADMIN_PASSWORD:-}" ]; then
    while :; do
      read -rsp "  Super Admin password (10+ characters, letters and a number): " SUPER_ADMIN_PASSWORD; echo
      read -rsp "  Type it again: " again; echo
      [ "$SUPER_ADMIN_PASSWORD" = "$again" ] || { warn "not the same, try again"; continue; }
      break
    done
  fi
  { [ ${#SUPER_ADMIN_PASSWORD} -ge 10 ] && grep -q '[0-9]' <<<"$SUPER_ADMIN_PASSWORD" && grep -q '[A-Za-z]' <<<"$SUPER_ADMIN_PASSWORD"; } \
    || die "the password needs 10 or more characters, with letters and a number"
  case "$SUPER_ADMIN_PASSWORD" in *\"*|*\\*|*\'*|*\$*|*\`*) die "please avoid quotes, \$, \` and \\ in this password" ;; esac
  umask 077
  cat > .env <<EOF
# Made by deploy/install.sh on $(date +%F). Keep a copy of this file with your backups:
# without SECRETS_KEY, saved SMS/Telegram/AI/mail connections cannot be read.
DOMAIN=$DOMAIN
POSTGRES_ADMIN_PASSWORD=$(openssl rand -hex 24)
APP_DB_PASSWORD=$(openssl rand -hex 24)
JWT_ACCESS_SECRET=$(openssl rand -hex 32)
SECRETS_KEY=$(openssl rand -hex 32)
EXPO_ACCESS_TOKEN=
SUPER_ADMIN_EMAIL=$SUPER_ADMIN_EMAIL
SUPER_ADMIN_PASSWORD='$SUPER_ADMIN_PASSWORD'
EOF
  chmod 600 .env
  ok "settings written to .env (secrets made with openssl; only root can read the file)"
else
  chmod 600 .env
  grep -q 'change-me' .env && die ".env still has 'change-me' values. Fill them in, or delete .env and run this again to make new ones"
  ok ".env found: keeping your settings"
fi
set -a; . ./.env; set +a

# ---------------------------------------------------------------- 4. Domain and firewall
say "4/7 Domain and firewall"
my_ip=$(curl -fsS --max-time 8 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
dns_ip=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1 {print $1}')
if [ -z "$dns_ip" ]; then
  warn "$DOMAIN does not point anywhere yet. Add an A record: $DOMAIN -> $my_ip. HTTPS starts once it does."
elif [ "$dns_ip" != "$my_ip" ]; then
  warn "$DOMAIN points to $dns_ip, but this server is $my_ip. Fix the A record, or HTTPS will not work."
else
  ok "$DOMAIN points to this server ($my_ip)"
fi
if command -v ufw >/dev/null 2>&1 && grep -q "Status: active" < <(ufw status); then
  ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  ok "firewall: ports 22, 80 and 443 open"
else
  ok "no active ufw firewall (check Hostinger's firewall allows ports 80 and 443)"
fi

# ---------------------------------------------------------------- 5. Backup before an update
if [ "$FIRST" = 0 ] && grep -qx db < <(docker compose ps --services --status running 2>/dev/null); then
  say "5/7 Backup before updating"
  sh deploy/backup.sh && ok "backup saved in backups/"
else
  say "5/7 Backup: nothing to back up yet (first install)"
fi

# ---------------------------------------------------------------- 6. Build and start
say "6/7 Building and starting (first time 5 to 10 minutes)"
docker compose up -d --build --remove-orphans
printf '  waiting for the app'
for i in $(seq 1 90); do
  if docker compose exec -T api node -e "fetch('http://localhost:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    echo; ok "the app is running"; break
  fi
  printf '.'; sleep 4
  [ "$i" = 90 ] && { echo; docker compose logs --tail 40 api; die "the app did not start. The lines above show why"; }
done
if [ "$FIRST" = 1 ]; then
  docker compose exec -T api node dist/cli/seed.js | sed 's/^/  /'
fi

# ---------------------------------------------------------------- 7. Check
say "7/7 Checking from the internet"
for i in $(seq 1 12); do
  curl -fsS --max-time 10 "https://$DOMAIN/api/health" >/dev/null 2>&1 && break
  [ "$i" = 1 ] && printf '  waiting for the HTTPS certificate'
  printf '.'; sleep 10
done
echo
sh deploy/smoke.sh || warn "some checks failed. If only HTTPS failed, the domain is probably not pointing here yet: run 'sh deploy/smoke.sh' again later"

if ! grep -q deploy/backup.sh < <(crontab -l 2>/dev/null); then
  (crontab -l 2>/dev/null; echo "0 2 * * * cd $(pwd) && sh deploy/backup.sh >> backups/backup.log 2>&1") | crontab -
  ok "daily backup at 02:00 added (kept 30 days in $(pwd)/backups)"
fi

say "Done"
cat <<EOF
  Open:         https://$DOMAIN
  Super Admin:  $SUPER_ADMIN_EMAIL (the password you chose)

  Next: sign in, add the bank and its Bank Admin, then follow docs/DEPLOY.md step 7.
  Keep a copy of .env somewhere safe (not on this server only).
EOF
