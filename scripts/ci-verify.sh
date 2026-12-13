#!/usr/bin/env bash
# Run inside the pinned Debian toolchain with a read-only checkout.
set -euo pipefail

export npm_config_cache=/inputs/npm
npm ci --include=dev --ignore-scripts --no-audit --no-fund --prefer-offline
mkdir -p node_modules/.cache /inputs/samples
ln -s /inputs/samples node_modules/.cache/turbo-tails-samples

# Chromium 1254 generated the checked-in rally sheet. Install its matching
# browser separately so updating the test library cannot change asset bytes.
tools=$(mktemp -d)
(
  cd "$tools"
  archive=$(npm pack --silent --ignore-scripts --prefer-offline playwright-core@1.65.0)
  digest=bcd48a807e98aad37b71d4ff2f7df8ce8d1af98c24ae989ccab1c995658f226fd0f8d9f64962278a5d35a13d266eef7a5381a0a11b426100fd0b3250823bbe94
  echo "$digest  $archive" | sha512sum --check --strict
  tar -xzf "$archive"
  node package/cli.js install --with-deps --no-shell chromium
)
# Playwright refreshed the Debian package lists while installing Chromium.
apt-get install -y --no-install-recommends ffmpeg git
# The runner owns the read-only checkout and the container installs its tools as root.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/work

# Use full Chromium with software WebGL for both asset baking and gameplay.
CHROMIUM=$(cd "$tools" && node -p 'require("./package").chromium.executablePath()')
export CHROMIUM CHROME_BIN="$tools/chromium"
cat > "$CHROME_BIN" <<'BROWSER'
#!/bin/sh
exec "$CHROMIUM" --disable-gpu-compositing --use-angle=swiftshader --enable-unsafe-swiftshader "$@"
BROWSER
chmod +x "$CHROME_BIN"

npm run verify
npm run build
if [[ -n ${PAGES_URL:-} ]]; then
  npm run export:site -- "$PAGES_URL"
fi
