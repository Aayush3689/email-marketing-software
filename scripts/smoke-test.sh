#!/usr/bin/env bash
set -euo pipefail

# Post-deployment smoke tests for FastConnect services, Nginx, TLS, and dependencies.
# Never prints secrets or sends production customer emails.
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT_DIR}/infrastructure/docker/docker-compose.yml}"
ENV_FILE="${ENV_FILE:-${ROOT_DIR}/.env}"
PUBLIC_CHECK="${PUBLIC_CHECK:-true}"

dc() {
  local docker_bin="docker"
  if ! docker info >/dev/null 2>&1 && sudo -n docker info >/dev/null 2>&1; then
    docker_bin="sudo -n docker"
  fi
  if [[ -f "$ENV_FILE" ]]; then
    $docker_bin compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
  else
    $docker_bin compose -f "$COMPOSE_FILE" "$@"
  fi
}

wait_http_ok() {
  local name="$1"
  local url="$2"
  local attempts="${3:-20}"
  local svc="${4:-}"
  local i=1
  while [[ $i -le $attempts ]]; do
    if curl -fsS --max-time 5 "$url" >/dev/null 2>&1; then
      echo "OK: ${name} (${url})"
      return 0
    fi
    sleep 2
    i=$((i + 1))
  done
  echo "FAIL: ${name} did not become healthy at ${url}" >&2
  if [[ -n "$svc" ]]; then
    dc ps -a "$svc" >&2 || true
    dc logs --tail 60 "$svc" >&2 || true
  fi
  return 1
}

echo "[1/5] Checking internal service health & readiness..."
wait_http_ok "API /healthz" "http://127.0.0.1:4000/healthz" 25 api
wait_http_ok "API /readyz" "http://127.0.0.1:4000/readyz" 25 api
wait_http_ok "Rust MTA :9100/healthz" "http://127.0.0.1:9100/healthz" 20 mail-engine
wait_http_ok "Mailbox Service /healthz" "http://127.0.0.1:4100/healthz" 20 mailbox-service

echo "[2/5] Checking frontend containers..."
wait_http_ok "Public Marketing Site (site)" "http://127.0.0.1:5172/" 15
wait_http_ok "Customer Console (web)" "http://127.0.0.1:5173/" 15
wait_http_ok "Webmail (mail)" "http://127.0.0.1:5174/" 15
wait_http_ok "Admin Console (admin)" "http://127.0.0.1:5175/" 15

echo "[3/5] Checking Nginx configuration syntax..."
dc exec -T nginx nginx -t >/dev/null
echo "OK: Nginx config syntax valid"

echo "[4/5] Checking TLS certificate validity (>= 7 days remaining)..."
CERT_FILE="${ROOT_DIR}/certs/fullchain.pem"
if [[ -s "$CERT_FILE" ]]; then
  if openssl x509 -in "$CERT_FILE" -checkend 604800 -noout >/dev/null 2>&1; then
    echo "OK: TLS certificate valid for at least 7 more days"
  else
    echo "WARN: TLS certificate expires within 7 days!" >&2
  fi
fi

if [[ "$PUBLIC_CHECK" == "true" ]]; then
  echo "[5/5] Checking public HTTPS endpoints..."
  wait_http_ok "Public Site" "${SMOKE_SITE_URL:-https://fastconnect.in/}" 10
  wait_http_ok "Public API" "${SMOKE_API_URL:-https://api.fastconnect.in/healthz}" 10
  wait_http_ok "Public App" "${SMOKE_APP_URL:-https://app.fastconnect.in/}" 10
  wait_http_ok "Public Webmail" "${SMOKE_MAIL_URL:-https://mail.fastconnect.in/}" 10
else
  echo "[5/5] Public HTTPS check skipped (PUBLIC_CHECK=${PUBLIC_CHECK})"
fi

echo "All smoke tests passed."
