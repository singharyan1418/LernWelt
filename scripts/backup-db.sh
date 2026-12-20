#!/usr/bin/env bash
set -euo pipefail

# LernWelt Cloud SQL Backup Script (pre-migration or scheduled export)
# Required env vars:
#   CLOUD_SQL_INSTANCE  (e.g., lernwelt-pg-prod)
#   BACKUP_BUCKET       (e.g., gs://lernwelt-db-backups)
#   SQL_DB_NAME         (default: lernwelt)

: "${CLOUD_SQL_INSTANCE:?CLOUD_SQL_INSTANCE must be set}"
: "${BACKUP_BUCKET:?BACKUP_BUCKET must be set (gs://...)}"
DB_NAME="${SQL_DB_NAME:-lernwelt}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="${BACKUP_BUCKET%/}/${DB_NAME}-${TIMESTAMP}.sql.gz"

echo "Starting Cloud SQL export for '${DB_NAME}' -> ${DEST}"
gcloud sql export sql "$CLOUD_SQL_INSTANCE" "$DEST" \
  --database="$DB_NAME" \
  --offload

echo "Export complete: ${DEST}"
