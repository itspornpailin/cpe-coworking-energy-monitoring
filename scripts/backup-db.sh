#!/usr/bin/env bash
# Back up the dashboard database to a dated .sql file, then delete old backups.
# Same job as backup-db.ps1, for Linux and macOS.
#   bash scripts/backup-db.sh [backup folder]      default folder: ~/cpe-backups
#   KEEP=30 bash scripts/backup-db.sh              how many backups to keep (default 14)
# Needs Docker running with the compose stack up. Exit code 0 only if the backup is complete.
set -euo pipefail
umask 077   # backups hold every reading and the hashed admin password

OUT_DIR="${1:-$HOME/cpe-backups}"
KEEP="${KEEP:-14}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target="$OUT_DIR/backup-$(date +%Y-%m-%d-%H%M).sql"
tmp="$target.part"

mkdir -p "$OUT_DIR"
trap 'rm -f "$tmp"' EXIT

docker compose --project-directory "$ROOT" exec -T db pg_dump -U cpe -d cpe_coworking > "$tmp"

# A finished pg_dump ends with this line. Anything else is a cut-off file.
if ! tail -n 5 "$tmp" | grep -q 'PostgreSQL database dump complete'; then
    echo "Backup incomplete, file removed: $target" >&2
    exit 1
fi
mv "$tmp" "$target"

ls -1t "$OUT_DIR"/backup-*.sql | tail -n +"$((KEEP + 1))" | xargs -r rm -f --
echo "OK $target ($(du -k "$target" | cut -f1) KB)"
