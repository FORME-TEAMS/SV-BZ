#!/usr/bin/env bash
set -euo pipefail
: "${PROJECT_DIR:?Set PROJECT_DIR}" "${BACKUP_DIR:?Set BACKUP_DIR}" "${APP_SERVICE:?Set APP_SERVICE}"
case "$APP_SERVICE" in *[!a-zA-Z0-9@_.-]*|'') exit 2;; esac
cd "$PROJECT_DIR"
systemctl stop "$APP_SERVICE"
trap 'systemctl start "$APP_SERVICE"' EXIT
backup_name="money-$(date -u +%Y%m%dT%H%M%SZ)-$(node -p "require('crypto').randomBytes(4).toString('hex')")"
node scripts/site-backup.js create "$PROJECT_DIR" "$BACKUP_DIR/$backup_name" --offline
node scripts/site-backup.js verify "$BACKUP_DIR/$backup_name"
node scripts/site-backup.js prune "$BACKUP_DIR" "--keep=${BACKUP_KEEP:-14}"
