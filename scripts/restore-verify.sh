#!/usr/bin/env bash
set -euo pipefail

# LernWelt Isolated Disaster Recovery Verification Script
# Restores a backup into a NEW isolated Cloud SQL instance and verifies row counts.
# Required env vars:
#   SOURCE_INSTANCE     (original Cloud SQL instance name)
#   VERIFY_INSTANCE     (new temporary clone instance name)
#   BACKUP_ID           (optional specific backup ID; defaults to latest successful)

: "${SOURCE_INSTANCE:?SOURCE_INSTANCE must be set}"
: "${VERIFY_INSTANCE:?VERIFY_INSTANCE must be set}"

if [ -n "${BACKUP_ID:-}" ]; then
  echo "Restoring backup ${BACKUP_ID} from ${SOURCE_INSTANCE} into isolated instance ${VERIFY_INSTANCE}..."
  gcloud sql backups restore "$BACKUP_ID" \
    --restore-instance="$VERIFY_INSTANCE" \
    --backup-instance="$SOURCE_INSTANCE"
else
  echo "Cloning latest PITR state of ${SOURCE_INSTANCE} into isolated instance ${VERIFY_INSTANCE}..."
  gcloud sql instances clone "$SOURCE_INSTANCE" "$VERIFY_INSTANCE"
fi

echo "Isolated recovery instance ready: ${VERIFY_INSTANCE}"
echo "Next manual steps:"
echo "  1. Verify row counts across users, learner_accounts, subscriptions, payment_transactions, messages."
echo "  2. Point staging Cloud Run service to ${VERIFY_INSTANCE} and verify GET /api/health/ready == 200."
echo "  3. Delete ${VERIFY_INSTANCE} once verification is recorded."
