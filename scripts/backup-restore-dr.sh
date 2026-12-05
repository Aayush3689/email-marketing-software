#!/usr/bin/env bash
set -euo pipefail

# Point-in-time PostgreSQL backup & verification drill for Disaster Recovery.
# Supports local retention + optional encrypted off-host S3 upload (BACKUP_S3_URI).
BACKUP_DIR="${BACKUP_DIR:-/var/backups/mailplat}"
DATABASE_URL="${DATABASE_URL:?DATABASE_URL environment variable is required}"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DUMP_FILE="${BACKUP_DIR}/mailplat-${STAMP}.dump"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

mkdir -p "$BACKUP_DIR" 2>/dev/null || true
if [[ ! -w "$BACKUP_DIR" ]]; then
  BACKUP_DIR="${HOME}/.local/backups/mailplat"
  DUMP_FILE="${BACKUP_DIR}/mailplat-${STAMP}.dump"
  mkdir -p "$BACKUP_DIR"
fi
chmod 700 "$BACKUP_DIR"

echo "[1/5] Creating custom-format pg_dump snapshot -> ${DUMP_FILE}"
if command -v pg_dump >/dev/null 2>&1; then
  pg_dump --format=custom --no-owner --no-acl --file="$DUMP_FILE" "$DATABASE_URL"
else
  DOCKER_BIN="docker"
  if ! docker info >/dev/null 2>&1 && sudo -n docker info >/dev/null 2>&1; then
    DOCKER_BIN="sudo -n docker"
  fi
  if [[ -f "${ROOT_DIR}/.env" ]]; then
    $DOCKER_BIN compose --env-file "${ROOT_DIR}/.env" -f "${ROOT_DIR}/infrastructure/docker/docker-compose.yml" exec -T postgres \
      pg_dump -U "${POSTGRES_USER:-mailplat}" -d "${POSTGRES_DB:-mailplat}" --format=custom --no-owner --no-acl > "$DUMP_FILE"
  else
    $DOCKER_BIN compose -f "${ROOT_DIR}/infrastructure/docker/docker-compose.yml" exec -T postgres \
      pg_dump -U "${POSTGRES_USER:-mailplat}" -d "${POSTGRES_DB:-mailplat}" --format=custom --no-owner --no-acl > "$DUMP_FILE"
  fi
fi
chmod 600 "$DUMP_FILE"

echo "[2/5] Verifying archive integrity via pg_restore --list"
if command -v pg_restore >/dev/null 2>&1; then
  pg_restore --list "$DUMP_FILE" > "${DUMP_FILE}.toc"
  if [[ -n "${DR_VERIFY_DATABASE_URL:-}" ]]; then
    pg_restore --clean --if-exists --no-owner --no-acl --dbname="$DR_VERIFY_DATABASE_URL" "$DUMP_FILE"
    psql "$DR_VERIFY_DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT COUNT(*) AS org_count FROM organizations;"
  fi
fi

if [[ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]]; then
  echo "[3/5] Encrypting archive with AES-256-CBC (PBKDF2)"
  openssl enc -aes-256-cbc -salt -pbkdf2 -pass env:BACKUP_ENCRYPTION_PASSPHRASE \
    -in "$DUMP_FILE" -out "${DUMP_FILE}.enc"
  rm -f "$DUMP_FILE"
  DUMP_FILE="${DUMP_FILE}.enc"
  chmod 600 "$DUMP_FILE"
fi

if [[ -d "${SPOOL_DIR:-/var/spool/mailplat}" ]]; then
  echo "[4/5] Archiving local spool directory snapshot"
  tar -czf "${BACKUP_DIR}/spool-${STAMP}.tar.gz" -C "${SPOOL_DIR:-/var/spool/mailplat}" .
  chmod 600 "${BACKUP_DIR}/spool-${STAMP}.tar.gz"
fi

if [[ -n "${BACKUP_S3_URI:-}" ]] && command -v aws >/dev/null 2>&1; then
  echo "[5/5] Uploading off-host backup to ${BACKUP_S3_URI}"
  aws s3 cp "$DUMP_FILE" "${BACKUP_S3_URI%/}/$(basename "$DUMP_FILE")" --only-show-errors
  if [[ -f "${BACKUP_DIR}/spool-${STAMP}.tar.gz" ]]; then
    aws s3 cp "${BACKUP_DIR}/spool-${STAMP}.tar.gz" "${BACKUP_S3_URI%/}/spool-${STAMP}.tar.gz" --only-show-errors
  fi
else
  echo "[5/5] Off-host S3 upload skipped (set BACKUP_S3_URI and configure AWS CLI/IAM role to enable)"
fi

find "$BACKUP_DIR" -type f -mtime +"$RETENTION_DAYS" -delete || true
echo "DR backup complete: ${DUMP_FILE}"
