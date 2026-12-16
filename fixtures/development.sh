#!/bin/bash
set -euo pipefail
trap 'echo "WLC stage failed-line-$LINENO"' ERR
mode=$1
echo "WLC stage disk"
test "$(uname -m)" = aarch64
test "$(df -Pk / | awk 'NR==2 {print $4}')" -gt 2097152
echo "WLC stage dns"
getent hosts deb.debian.org >/dev/null
echo "WLC stage apt"
sudo apt-get -o APT::Update::Error-Mode=any update
sudo apt-get install -y curl ca-certificates libicu76 libssl3t64
echo "WLC stage $mode"
if [[ $mode == dotnet ]]; then
  curl -fsSL https://dot.net/v1/dotnet-install.sh -o /tmp/install.sh
  bash /tmp/install.sh --channel 10.0 --architecture arm64
  export PATH="$HOME/.dotnet:$PATH" DOTNET_CLI_TELEMETRY_OPTOUT=1
  build=(dotnet build --no-restore)
  serve=(dotnet run --no-build --no-launch-profile --urls http://127.0.0.1:8080)
  source_file=Program.cs
else
  version=v22.16.0
  archive=node-$version-linux-arm64.tar.gz
  url=https://nodejs.org/dist/$version
  curl -fsSL "$url/$archive" -o "$archive"
  curl -fsSL "$url/SHASUMS256.txt" -o sums
  grep "  $archive$" sums | sha256sum -c -
  tar xzf "$archive"
  export PATH="$PWD/node-$version-linux-arm64/bin:$PATH"
  build=(node node_modules/vite/bin/vite.js build)
  serve=(node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 8080 --strictPort)
  source_file=index.html
fi
stop_server() {
  kill -- "-$pid" 2>/dev/null || true
  wait "$pid" || true
}
for fs in ext4 9p; do
  echo "WLC stage $mode $fs"
  base=$HOME
  if [[ $fs == 9p ]]; then base=/work; fi
  mkdir "$base/app"
  cd "$base/app"
  if [[ $mode == dotnet ]]; then
    dotnet new web -f net10.0
    echo 'var app = WebApplication.CreateBuilder(args).Build(); app.MapGet("/", () => "marker0"); app.Run();' > Program.cs
  else
    echo '{"scripts":{"build":"vite build","dev":"vite"},"dependencies":{"react":"19.2.0","react-dom":"19.2.0","vite":"7.3.1"}}' > package.json
    echo '<div id="root">marker0</div><script type="module" src="/main.jsx"></script>' > index.html
    echo 'import React from "react";import {createRoot} from "react-dom/client";createRoot(document.querySelector("#root")).render(<p>ready</p>)' > main.jsx
    echo "WLC stage npm $fs"
    npm install --no-audit --no-fund --no-bin-links
  fi
  for round in 1 2 3; do
    echo "WLC stage build $fs $round"
    started=$(date +%s%3N)
    sed -i "s/marker[0-9]/marker$round/" "$source_file"
    "${build[@]}"
    built=$(date +%s%3N)
    echo "WLC stage serve $fs $round"
    setsid "${serve[@]}" > /tmp/server.log 2>&1 &
    pid=$!
    trap stop_server EXIT
    for attempt in {1..120}; do
      if curl -fs --max-time 2 http://127.0.0.1:8080/ | grep -q "marker$round"; then break; fi
      kill -0 "$pid"
      sleep 1
    done
    curl -fs --max-time 5 http://127.0.0.1:8080/ | grep -q "marker$round"
    ready=$(date +%s%3N)
    echo "WLC result $mode $fs $round build_ms $((built-started)) restart_ms $((ready-built))"
    stop_server
    trap - EXIT
  done
done
echo "WLC passed $mode"
