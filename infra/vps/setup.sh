#!/usr/bin/env bash
# Prepares a new, empty Ubuntu server once, as root: updates, Docker, firewall, sign-in by key only, new passwords, the
# database, the site and a backup every night. docs/runbooks/vps-server.md
#
#   bash /opt/bions/infra/vps/setup.sh <the name people open, for example demo.example.com>
set -euo pipefail
fail() { echo "Stopped: $1" >&2; exit 1; }
site=${1:-}
[[ "$site" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || fail "give the name people open, without https://"
[[ ! -e /etc/bions/release.env ]] || fail "this server is set up already. For a new version use release.sh."
# Otherwise the next step would lock everybody out.
[[ -s /root/.ssh/authorized_keys ]] || fail "put your public SSH key in /root/.ssh/authorized_keys first."
cd "$(dirname "$0")"

echo "== Updates, Docker and the firewall"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get upgrade -y -qq
# From Ubuntu itself, so its automatic security updates cover Docker too.
apt-get install -y -qq docker.io docker-compose-v2 docker-buildx git ufw openssl
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
# The first file that names a setting wins, so this comes before the one of the provider.
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/00-bions.conf
sshd -t
systemctl reload ssh

echo "== Folders and new passwords"
umask 077
mkdir -p /etc/bions /srv/bions/backups
install -d -m 755 /srv/bions /srv/bions/web
install -d -o 54321 -g 54321 -m 750 /srv/bions/oracle
install -d -o 1000 -g 1000 -m 750 /srv/bions/private-files
password() { echo "A$(openssl rand -hex 14)"; }
cat > /etc/bions/app.env <<ENV
DB_PASSWORD=$(password)
JWT_SECRET_HEX=$(openssl rand -hex 32)
EMAIL_ENABLED=true
SMTP_HOST=mailpit
SMTP_PORT=1025
ENV
cat > /root/bions-passwords.txt <<ENV
DB_OWNER_PASSWORD=$(password)
DEV_DEMO_PASSWORD=$(password)
ENV
cp /root/bions-passwords.txt /etc/bions/setup.env
cat > /etc/bions/release.env <<ENV
COMPOSE_FILE=$(realpath ../aws/compose.yml):$(realpath compose.yml)
BIONS_IMAGE=
SITE_ADDRESS=$site
SITE_ORIGIN=https://$site
BIONS_DATA_DIR=/srv/bions
BIONS_RUN_DIR=/etc/bions
COMPOSE_PROFILES=uploads
UPLOADS_ENABLED=true
CLAMAV_HOST=clamav
ENV

echo "== Database"
bash release.sh oracle mailpit
set -a; . /etc/bions/release.env; set +a
bash ../aws/setup-database.sh
rm /etc/bions/setup.env

echo "== Site and nightly backup"
bash release.sh
# 19:30 UTC is 02:30 in Jakarta.
echo "30 19 * * * root bash $PWD/backup.sh 2>&1 | logger -t bions-backup" > /etc/cron.d/bions-backup
chmod 644 /etc/cron.d/bions-backup
echo "Ready: https://$site"
echo "Real e-mail and the AI assistant are still off: bash $PWD/set-keys.sh"
