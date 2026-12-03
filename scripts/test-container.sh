#!/usr/bin/env bash
set -euo pipefail

image=${1:-keycloak-app-launcher:test}
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
container="keycloak-launcher-smoke-$$-${RANDOM}"
temporary=$(mktemp -d)
cleanup() {
  docker rm -f "$container" >/dev/null 2>&1 || true
  rm -rf "$temporary"
}
trap cleanup EXIT

docker run --detach --rm --name "$container" \
  --read-only --user 101:101 --cap-drop ALL \
  --security-opt no-new-privileges \
  --tmpfs /tmp:rw,noexec,nosuid,size=16m,mode=1777 \
  --publish 127.0.0.1::8080 \
  --mount "type=bind,source=${repo_root}/config.example.yaml,target=/usr/share/nginx/html/config.yaml,readonly" \
  "$image" >/dev/null

address=$(docker port "$container" 8080/tcp)
url="http://${address}"
ready=false
for attempt in $(seq 1 30); do
  if curl --fail --silent --max-time 2 "${url}/healthz" >"${temporary}/health"; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  docker logs "$container"
  echo 'The read-only container did not become ready.' >&2
  exit 1
fi

[[ $(cat "${temporary}/health") == ok ]]
for asset in / /app.js /app.css /config.yaml; do
  curl --fail --silent --max-time 5 --dump-header "${temporary}/headers" "${url}${asset}" >"${temporary}/body"
  grep -Eiq '^Content-Security-Policy:.*connect-src .self. https:;' "${temporary}/headers"
  grep -Eiq '^Content-Security-Policy:.*frame-ancestors .none.;' "${temporary}/headers"
  grep -Eiq '^X-Content-Type-Options: nosniff' "${temporary}/headers"
  grep -Eiq '^Referrer-Policy: no-referrer' "${temporary}/headers"
done
cmp "${repo_root}/config.example.yaml" "${temporary}/body"
grep -Eiq '^Content-Type: application/yaml' "${temporary}/headers"
grep -Eiq '^Cache-Control: no-store' "${temporary}/headers"
[[ $(curl --silent --max-time 5 --output /dev/null --write-out '%{http_code}' "${url}/.env") == 404 ]]
[[ $(docker exec "$container" id -u) == 101 ]]
docker exec "$container" sh -c '
  if touch /usr/share/nginx/html/should-not-write 2>/dev/null; then exit 1; fi
  touch /tmp/launcher-write-check
  rm /tmp/launcher-write-check
'
echo 'Container smoke test passed: non-root, read-only root, writable /tmp, mounted YAML, assets and security headers.'
