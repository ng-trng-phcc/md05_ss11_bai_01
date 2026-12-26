#!/usr/bin/env bash
# Authentic end-to-end verification for md05_ss11_bai_01.
# Lifecycle: Frontend running -> HTTP 200, stopped -> HTTP 502, restarted -> HTTP 200.
set -Eeuo pipefail

PROJECT="rikkei-ss11-bai01"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

# Support both rootful (/var/run/docker.sock) and rootless Docker hosts.
if [[ -z "${DOCKER_HOST:-}" ]]; then
  ROOTLESS_SOCK="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/docker.sock"
  if [[ -S "${ROOTLESS_SOCK}" ]]; then
    export DOCKER_HOST="unix://${ROOTLESS_SOCK}"
  elif [[ -S "/var/run/docker.sock" ]]; then
    export DOCKER_HOST="unix:///var/run/docker.sock"
  fi
fi

# shellcheck disable=SC1091
if [[ -f "${ROOT_DIR}/.env" ]]; then
  set -a; source "${ROOT_DIR}/.env"; set +a
fi
PROXY_HOST_PORT="${PROXY_HOST_PORT:-18080}"
PROXY_URL="http://127.0.0.1:${PROXY_HOST_PORT}/"

cd "${ROOT_DIR}"
compose() { docker compose -p "${PROJECT}" "$@"; }

http_code() {
  curl -sS --max-time 3 -o /dev/null -w '%{http_code}' "$1" 2>/dev/null || echo "000"
}

wait_for_code() {
  local url="$1" expected="$2" timeout="${3:-20}" elapsed=0 code
  while (( elapsed < timeout )); do
    code="$(http_code "${url}")"
    if [[ "${code}" == "${expected}" ]]; then
      echo "${code}"
      return 0
    fi
    sleep 1
    (( elapsed += 1 ))
  done
  echo "${code}"
  return 1
}

RESTORE_NEEDED=0
cleanup() {
  # Always restore the assignment-specific frontend if verification aborts.
  if (( RESTORE_NEEDED == 1 )); then
    compose start frontend >/dev/null 2>&1 || true
    wait_for_code "${PROXY_URL}" 200 20 >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

echo "=== md05_ss11_bai_01 — Nginx reverse proxy verification ==="
echo "Proxy URL (loopback-only lab access): ${PROXY_URL}"
echo

echo -n "Nginx configuration: "
if compose exec -T nginx nginx -t >/dev/null 2>&1; then
  echo "PASS"
else
  echo "FAIL"
  exit 1
fi

echo -n "Initial upstream availability: "
UP_CODE="$(wait_for_code "${PROXY_URL}" 200 20 || true)"
if [[ "${UP_CODE}" == "200" ]]; then
  echo "PASS"
else
  echo "FAIL (HTTP ${UP_CODE})"
  exit 1
fi

echo "Initial proxy response: HTTP ${UP_CODE}"
if [[ "${UP_CODE}" != "200" ]]; then
  echo "Overall verification: FAIL"
  exit 1
fi

echo "Stopping assignment-specific frontend..."
compose stop frontend >/dev/null
RESTORE_NEEDED=1

FAIL_CODE="$(wait_for_code "${PROXY_URL}" 502 15 || true)"
echo "Upstream failure response: HTTP ${FAIL_CODE}"
if [[ "${FAIL_CODE}" != "502" ]]; then
  echo "Overall verification: FAIL"
  exit 1
fi

echo "Restarting assignment-specific frontend..."
compose start frontend >/dev/null
RESTORE_NEEDED=0

RECOVER_CODE="$(wait_for_code "${PROXY_URL}" 200 20 || true)"
echo "Frontend recovery response: HTTP ${RECOVER_CODE}"
if [[ "${RECOVER_CODE}" != "200" ]]; then
  echo "Overall verification: FAIL"
  exit 1
fi

echo
echo "Overall verification: PASS"
