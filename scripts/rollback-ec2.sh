#!/usr/bin/env bash
set -euo pipefail

# Restores the previous known-good FastConnect release on EC2.
# Safety guarantees:
# - Never runs docker compose down -v
# - Never deletes persistent volumes, Postgres data, DKIM keys, or TLS certs
# - Never automatically reverses destructive database migrations
# - Never enters a recursive rollback loop
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT_DIR}/infrastructure/docker/docker-compose.yml}"
ENV_FILE="${ENV_FILE:-${ROOT_DIR}/.env}"
STATE_DIR="${FASTCONNECT_STATE_DIR:-/var/lib/fastconnect}"
PREV_FILE="${STATE_DIR}/previous_release"
CURR_FILE="${STATE_DIR}/current_release"
LOCK_FILE="${STATE_DIR}/rollback.in_progress"

if [[ -f "$LOCK_FILE" ]]; then
  echo "CRITICAL: Rollback already in progress or previous rollback failed. Manual intervention required." >&2
  exit 1
fi

TARGET_TAG="${1:-}"
if [[ -z "$TARGET_TAG" && -f "$PREV_FILE" ]]; then
  TARGET_TAG="$(cat "$PREV_FILE" | tr -d '[:space:]')"
fi

if [[ -z "$TARGET_TAG" ]]; then
  echo "ERROR: No previous known-good release tag found to roll back to." >&2
  exit 1
fi

mkdir -p "$STATE_DIR"
touch "$LOCK_FILE"
trap 'rm -f "$LOCK_FILE"' EXIT

echo "Rolling back FastConnect application services to RELEASE_TAG=${TARGET_TAG}..."
export RELEASE_TAG="$TARGET_TAG"

if [[ -f "$ENV_FILE" ]]; then
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d --no-deps --no-build \
    api scheduler mailbox-service mail-engine web mail admin
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T nginx nginx -s reload || true
else
  docker compose -f "$COMPOSE_FILE" up -d --no-deps --no-build \
    api scheduler mailbox-service mail-engine web mail admin
fi

PUBLIC_CHECK="${PUBLIC_CHECK:-false}" "${ROOT_DIR}/scripts/smoke-test.sh"

echo "$TARGET_TAG" > "$CURR_FILE"
echo "Rollback to ${TARGET_TAG} succeeded and passed health checks."
