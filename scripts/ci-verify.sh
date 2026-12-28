#!/usr/bin/env bash
# Run inside the pinned Debian toolchain or directly on the prepared runner.
set -euo pipefail

inputs=${CI_INPUTS:-/inputs}
work=${CI_WORKDIR:-/work}

export npm_config_cache=$inputs/npm
npm ci --include=dev --ignore-scripts --no-audit --no-fund --prefer-offline
mkdir -p node_modules/.cache "$inputs/samples"
ln -sfn "$inputs/samples" node_modules/.cache/turbo-tails-samples

# The CI image preinstalls the pinned browser. Local runs install it on demand.
if [[ ! -x ${CHROME_BIN:-} ]]; then
  tools=$(mktemp -d)
  CHROME_BIN=$(bash "$(dirname "$0")/ci-toolchain.sh" "$tools")
  export CHROME_BIN
fi
# The runner owns the checkout while the container installs its tools as root.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0="$work"

if [[ $# -eq 0 ]]; then
  npm run verify
  npm run build
elif [[ $1 == build ]]; then
  npm run build
else
  exec "$@"
fi
if [[ -n ${PAGES_URL:-} ]]; then
  npm run export:site -- "$PAGES_URL"
fi
