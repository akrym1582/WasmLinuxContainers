param([string]$CodeRoot, [string]$Candidate)
$ErrorActionPreference = 'Stop'
$baseline = Join-Path $CodeRoot 'published.vsix'
Invoke-WebRequest 'https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.4/wasm-linux-containers-browser-0.0.4.vsix' -OutFile $baseline
if ((Get-FileHash $baseline).Hash -ne '243fc9150e138bc4423f3bfbd99891d975c1043358db35cbc34b93c7e55cc992') { throw 'Unexpected release digest' }
$originalPath = $env:PATH
foreach ($vsix in @($baseline, $Candidate)) {
  $dir = Join-Path $CodeRoot ([IO.Path]::GetFileNameWithoutExtension($vsix))
  $env:WLC_RUN = $dir
  $env:UNKERNEL_CACHE_DIR = "$dir/distro"
  New-Item -ItemType Directory -Path "$dir/profile/User","$dir/work","$dir/harness" | Out-Null
  '{"extensions.autoUpdate":false,"extensions.autoCheckUpdates":false,"update.mode":"none","telemetry.telemetryLevel":"off","workbench.startupEditor":"none"}' | Set-Content "$dir/profile/User/settings.json"
  '{"name":"wlc-host","publisher":"wlc-test","version":"0.0.1","main":"./extension.cjs","engines":{"vscode":"^1.96.0"}}' | Set-Content "$dir/harness/package.json"
  'exports.activate=()=>{}' | Set-Content "$dir/harness/extension.cjs"
  'shared-content' | Set-Content "$dir/work/input"
  & "$CodeRoot/bin/code.cmd" --user-data-dir "$dir/profile" --extensions-dir "$dir/extensions" --install-extension "$vsix" --force
  if ($LASTEXITCODE) { throw "Failed installation" }
  $env:PATH = "$env:SystemRoot\System32;$env:SystemRoot"
  $test = Join-Path $PSScriptRoot 'vscode-windows-host.cjs'
  $argsList = @("--user-data-dir=$dir/profile","--extensions-dir=$dir/extensions","--extensionDevelopmentPath=$dir/harness","--extensionTestsPath=$test","--disable-workspace-trust","--skip-welcome","--skip-release-notes","--disable-gpu","--force-disable-user-env","$dir/work")
  $app = Start-Process "$CodeRoot/Code.exe" -ArgumentList ($argsList | ForEach-Object { '"'+$_+'"' }) -PassThru
  if (!$app.WaitForExit(210000)) { $app.Kill($true); throw 'VS Code timeout' }
  $env:PATH = $originalPath
  Write-Host "$vsix exited $($app.ExitCode)"
  if (Test-Path "$dir/result.log") { Get-Content "$dir/result.log" }
  Get-ChildItem "$dir/profile/logs" -Recurse -Filter '*Wasm Linux Containers.log' | Get-Content
  if ($vsix -eq $Candidate -and ($app.ExitCode -or !(Select-String -Path "$dir/result.log" -SimpleMatch '["PASS"]' -Quiet))) { throw 'Windows Start Linux failed' }
}
