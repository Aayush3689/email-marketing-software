#!/usr/bin/env bash
set -euo pipefail

# Applies SQL migrations in migrations/ sequentially and records applied versions.
# Includes a pre-flight destructive SQL guard so unapproved DROP/TRUNCATE operations halt deployment.
DATABASE_URL="${DATABASE_URL:?DATABASE_URL environment variable is required}"
ALLOW_DESTRUCTIVE_MIGRATION="${ALLOW_DESTRUCTIVE_MIGRATION:-false}"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

run_psql() {
  if command -v psql >/dev/null 2>&1; then
    psql "$DATABASE_URL" "$@"
  else
    local docker_bin="docker"
    if ! docker info >/dev/null 2>&1 && sudo -n docker info >/dev/null 2>&1; then
      docker_bin="sudo -n docker"
    fi
    if [[ -f "${ROOT_DIR}/.env" ]]; then
      $docker_bin compose --env-file "${ROOT_DIR}/.env" -f "${ROOT_DIR}/infrastructure/docker/docker-compose.yml" exec -T postgres \
        psql -U "${POSTGRES_USER:-mailplat}" -d "${POSTGRES_DB:-mailplat}" "$@"
    else
      $docker_bin compose -f "${ROOT_DIR}/infrastructure/docker/docker-compose.yml" exec -T postgres \
        psql -U "${POSTGRES_USER:-mailplat}" -d "${POSTGRES_DB:-mailplat}" "$@"
    fi
  fi
}

check_destructive_sql() {
  local file="$1"
  local matches
  matches="$(grep -niE '^\s*(DROP\s+(TABLE|DATABASE|SCHEMA|COLUMN)|TRUNCATE\s+TABLE)\b' "$file" || true)"
  if [[ -n "$matches" && "$ALLOW_DESTRUCTIVE_MIGRATION" != "true" ]]; then
    echo "ERROR: Potentially destructive SQL detected in $(basename "$file"):" >&2
    echo "$matches" >&2
    echo "Set ALLOW_DESTRUCTIVE_MIGRATION=true only after explicit review and verified backup." >&2
    exit 1
  fi
}

run_psql -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE IF NOT EXISTS schema_migrations (
    version    TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
SQL

for file in "${ROOT_DIR}"/migrations/*.sql; do
    version="$(basename "$file")"
    already_applied="$(run_psql -v ON_ERROR_STOP=1 -v ver="$version" -tA <<'SQL'
SELECT 1 FROM schema_migrations WHERE version = :'ver';
SQL
)"
    if [[ "$already_applied" == "1" ]]; then
        echo "Skipping already applied migration: $version"
        continue
    fi

    check_destructive_sql "$file"
    echo "Applying migration: $version"
    run_psql -v ON_ERROR_STOP=1 --single-transaction -f - < "$file"
    run_psql -v ON_ERROR_STOP=1 -v ver="$version" <<'SQL'
INSERT INTO schema_migrations (version) VALUES (:'ver') ON CONFLICT DO NOTHING;
SQL
done

echo "All migrations applied successfully."
