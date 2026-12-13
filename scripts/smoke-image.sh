#!/usr/bin/env bash
# Test the exact local image and release pair before publication.
set -euo pipefail
cd "$(dirname "$0")/.."
image=${1:?Usage: bash scripts/smoke-image.sh IMAGE}
container=$(docker run --detach --pull=never --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --publish 127.0.0.1::3000 "$image")
trap 'docker container rm --force "$container" >/dev/null' EXIT

# Wait for Docker's own HTTP probe, including on a cold runner.
deadline=$((SECONDS + 45))
while [[ $(docker inspect --format '{{.State.Health.Status}}' "$container") != healthy ]]; do
  if ((SECONDS >= deadline)) || [[ $(docker inspect --format '{{.State.Running}}' "$container") != true ]]; then
    docker logs "$container"
    docker inspect --format '{{json .State.Health}}' "$container"
    exit 1
  fi
  sleep 1
done
address=$(docker port "$container" 3000/tcp)
[[ $address == 127.0.0.1:* ]]
curl --noproxy '*' --fail --silent --show-error --max-time 5 "http://$address/" | grep -F 'src="main.js?v='

# Keep integrity checks outside the shipped runtime.
docker exec --interactive "$container" /nodejs/bin/node --input-type=module - "$(<.nvmrc)" <<'NODE'
import assert from 'node:assert/strict'
import { readdirSync, existsSync } from 'node:fs'
assert.notEqual(process.getuid(), 0)
assert.equal(process.versions.node.split('.')[0], process.argv[2])
assert.deepEqual(readdirSync('/app').sort(), ['client.bin', 'server.mjs'])
assert.ok(!existsSync('/nodejs/bin/npm'))
console.log('Runtime', process.version, process.arch, 'uid', process.getuid())
NODE
for file in server.mjs client.bin; do
  docker cp "$container:/app/$file" - | tar -xO | cmp - "dist/$file"
done
