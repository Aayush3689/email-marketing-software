#!/usr/bin/env bash
set -euo pipefail

# Safe, versioned EC2 deployment script with pre-deploy backup, migration safety,
# health verification, smoke tests, release history logging, and automatic rollback.
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT_DIR}/infrastructure/docker/docker-compose.yml}"
ENV_FILE="${ENV_FILE:-${ROOT_DIR}/.env}"
STATE_DIR="${FASTCONNECT_STATE_DIR:-/var/lib/fastconnect}"
RELEASES_LOG="${STATE_DIR}/releases.jsonl"
CURR_FILE="${STATE_DIR}/current_release"
PREV_FILE="${STATE_DIR}/previous_release"

RELEASE_TAG="${RELEASE_TAG:-$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || date -u +%Y%m%d%H%M%S)}"
GIT_SHA="${GIT_SHA:-$(git -C "$ROOT_DIR" rev-parse HEAD 2>/dev/null || echo unknown)}"
BRANCH="${BRANCH:-$(git -C "$ROOT_DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || echo main)}"
PULL_IMAGES="${PULL_IMAGES:-true}"
AUTO_ROLLBACK="${AUTO_ROLLBACK:-true}"
RUN_PREDEPLOY_BACKUP="${RUN_PREDEPLOY_BACKUP:-true}"
START_EPOCH="$(date +%s)"

if ! mkdir -p "$STATE_DIR" 2>/dev/null || [[ ! -w "$STATE_DIR" ]]; then
  STATE_DIR="${HOME}/.local/state/fastconnect"
  RELEASES_LOG="${STATE_DIR}/releases.jsonl"
  CURR_FILE="${STATE_DIR}/current_release"
  PREV_FILE="${STATE_DIR}/previous_release"
  mkdir -p "$STATE_DIR"
fi

DOCKER_BIN="docker"
if ! docker info >/dev/null 2>&1 && sudo -n docker info >/dev/null 2>&1; then
  DOCKER_BIN="sudo -n docker"
fi

dc() {
  $DOCKER_BIN compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

log_release() {
  local status="$1"
  local mig_status="$2"
  local smoke_status="$3"
  local rb_status="$4"
  local duration=$(( $(date +%s) - START_EPOCH ))
  printf '{"releaseTag":"%s","gitSha":"%s","branch":"%s","timestamp":"%s","status":"%s","migrationStatus":"%s","smokeStatus":"%s","rollbackStatus":"%s","durationSec":%d}\n' \
    "$RELEASE_TAG" "$GIT_SHA" "$BRANCH" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    "$status" "$mig_status" "$smoke_status" "$rb_status" "$duration" >> "$RELEASES_LOG"
}

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: Production .env file missing at ${ENV_FILE}. Refusing to deploy." >&2
  exit 1
fi

# Safely parse .env KEY=VALUE lines without executing arbitrary shell tokens or spaces
while IFS= read -r raw_line || [[ -n "$raw_line" ]]; do
  line="${raw_line%$'\r'}"
  [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
  [[ "$line" != *=* ]] && continue
  key="${line%%=*}"
  key="${key#"${key%%[![:space:]]*}"}"
  key="${key%"${key##*[![:space:]]}"}"
  [[ ! "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] && continue
  val="${line#*=}"
  if [[ "$val" =~ ^\"(.*)\"$ ]]; then
    val="${BASH_REMATCH[1]}"
  elif [[ "$val" =~ ^\'(.*)\'$ ]]; then
    val="${BASH_REMATCH[1]}"
  fi
  export "$key=$val"
done < "$ENV_FILE"

for req_var in POSTGRES_USER POSTGRES_DB JWT_ACCESS_SECRET JWT_REFRESH_SECRET; do
  if [[ -z "${!req_var:-}" ]]; then
    echo "ERROR: Required environment variable ${req_var} is missing or empty in ${ENV_FILE}." >&2
    exit 1
  fi
done
if [[ -z "${DKIM_KEK_HEX:-}" && -z "${DKIM_KEK_KEYS:-}" && -z "${DKIM_KEK_V1_HEX:-}" ]]; then
  echo "ERROR: DKIM KEK configuration (DKIM_KEK_HEX or DKIM_KEK_KEYS) is missing in ${ENV_FILE}." >&2
  exit 1
fi
echo "OK: Environment configuration validated (secrets redacted)"

export RELEASE_TAG
PREV_TAG=""
if [[ -f "$CURR_FILE" ]]; then
  PREV_TAG="$(cat "$CURR_FILE" | tr -d '[:space:]')"
  if [[ -n "$PREV_TAG" && "$PREV_TAG" != "$RELEASE_TAG" ]]; then
    echo "$PREV_TAG" > "$PREV_FILE"
  fi
fi

# Step 1: Pre-deploy PostgreSQL backup (when DB is running)
if [[ "$RUN_PREDEPLOY_BACKUP" == "true" ]] && dc ps --status running postgres | grep -q postgres; then
  echo "Running pre-deploy PostgreSQL backup..."
  DATABASE_URL="${DATABASE_URL:-postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD:-}@127.0.0.1:5432/${POSTGRES_DB}}" \
    "${ROOT_DIR}/scripts/backup-restore-dr.sh"
fi

# Step 2: Pull or build versioned Docker images BEFORE replacing running services
if [[ "$PULL_IMAGES" == "true" ]]; then
  echo "Pulling versioned images for RELEASE_TAG=${RELEASE_TAG}..."
  dc pull dovecot api scheduler mailbox-service mail-engine site web mail admin
else
  echo "Building versioned images locally for RELEASE_TAG=${RELEASE_TAG}..."
  dc build dovecot api scheduler mailbox-service mail-engine site web mail admin
fi

# Step 3: Apply backward-compatible SQL migrations
MIGRATION_STATUS="skipped"
if [[ -d "${ROOT_DIR}/migrations" ]]; then
  echo "Checking & applying database migrations..."
  DATABASE_URL="${DATABASE_URL:-postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD:-}@127.0.0.1:5432/${POSTGRES_DB}}" \
    "${ROOT_DIR}/scripts/migrate.sh"
  MIGRATION_STATUS="passed"
fi

# Step 4: Roll out updated services (preserving Postgres, Redis, RabbitMQ, and persistent volumes)
echo "Ensuring TLS certificates and permissions for mail-engine & dovecot..."
dc run --rm --no-deps tls-init

echo "Updating application containers for RELEASE_TAG=${RELEASE_TAG}..."
dc up -d --no-deps --no-build \
  dovecot api scheduler mailbox-service mail-engine site web mail admin
dc up -d --no-deps \
  node-exporter prometheus grafana nginx
dc exec -T nginx nginx -s reload

# Step 5: Verify health & run smoke tests; auto-rollback on failure
if "${ROOT_DIR}/scripts/smoke-test.sh"; then
  echo "$RELEASE_TAG" > "$CURR_FILE"
  log_release "succeeded" "$MIGRATION_STATUS" "passed" "not_needed"
  echo "Deployment of ${RELEASE_TAG} succeeded!"
  exit 0
fi

echo "ERROR: Post-deployment smoke tests failed for ${RELEASE_TAG}." >&2
if [[ "$AUTO_ROLLBACK" == "true" && -n "$PREV_TAG" && "$PREV_TAG" != "$RELEASE_TAG" ]]; then
  echo "Initiating automatic rollback to ${PREV_TAG}..." >&2
  if "${ROOT_DIR}/scripts/rollback-ec2.sh" "$PREV_TAG"; then
    log_release "failed_rolled_back" "$MIGRATION_STATUS" "failed" "succeeded"
  else
    log_release "failed_rollback_failed" "$MIGRATION_STATUS" "failed" "failed"
  fi
else
  log_release "failed" "$MIGRATION_STATUS" "failed" "skipped"
fi
exit 1
