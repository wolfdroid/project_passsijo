#!/usr/bin/env bash
# Every night (/etc/cron.d/bions-backup): one copy of the database and the private files from the same moment. The site is
# away for a minute or two. Keeps the last 7. How to put one back: docs/runbooks/vps-server.md
# shortcut: the copies are on the server's own disk, so only the provider's weekly backup survives a lost server; copy them elsewhere before real use.
set -euo pipefail
set -a; . /etc/bions/release.env; set +a
umask 077
copies=$BIONS_DATA_DIR/backups
copy=$copies/bions-$(date -u +%Y%m%dT%H%M%SZ).tar.gz

trap 'docker compose up -d --wait' EXIT
docker compose stop api worker oracle
tar -C "$BIONS_DATA_DIR" -czf "$copy.part" oracle private-files
mv "$copy.part" "$copy"
ls -1t "$copies"/bions-*.tar.gz | tail -n +8 | xargs -r rm --
echo "Saved $copy ($(du -h "$copy" | cut -f1))"
