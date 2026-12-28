#!/usr/bin/env bash
# Install the pinned CI browser toolchain once for verification and asset baking.
set -euo pipefail

target=${1:-/opt/ci-toolchain}
tools="$target/tools"
browsers="$target/browsers"
mkdir -p "$tools" "$browsers"

(
  cd "$tools"
  archive=$(npm pack --silent --ignore-scripts --prefer-offline playwright-core@1.65.0)
  digest=bcd48a807e98aad37b71d4ff2f7df8ce8d1af98c24ae989ccab1c995658f226fd0f8d9f64962278a5d35a13d266eef7a5381a0a11b426100fd0b3250823bbe94
  echo "$digest  $archive" | sha512sum --check --strict >&2
  tar -xzf "$archive"
  rm -f "$archive"
  # Chromium 1254 generated the checked-in rally sheet. Install its matching
  # browser separately so updating the test library cannot change asset bytes.
  PLAYWRIGHT_BROWSERS_PATH="$browsers" node package/cli.js install --with-deps --no-shell chromium >&2
)
# Playwright refreshed the Debian package lists while installing Chromium.
apt-get install -y --no-install-recommends ffmpeg git >&2

# Use full Chromium with software WebGL for both asset baking and gameplay.
chromium=$(cd "$tools" && PLAYWRIGHT_BROWSERS_PATH="$browsers" node -p 'require("./package").chromium.executablePath()')
chrome_bin="$target/chromium"
relative_chromium=$(realpath --relative-to="$target" "$chromium")
cat > "$chrome_bin" <<BROWSER
#!/bin/sh
exec "\$(dirname "\$0")/$relative_chromium" --disable-gpu-compositing --use-angle=swiftshader --enable-unsafe-swiftshader "\$@"
BROWSER
chmod 755 "$chrome_bin"
printf '%s\n' "$chrome_bin"
