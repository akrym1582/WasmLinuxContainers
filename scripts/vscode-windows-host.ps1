param([string]$CodeRoot, [string]$Candidate, [switch]$ComparePublished)
$ErrorActionPreference = 'Stop'
$packages = @($Candidate)
if ($ComparePublished) {
  $baseline = Join-Path $CodeRoot 'published.vsix'
  Invoke-WebRequest 'https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.4/wasm-linux-containers-browser-0.0.4.vsix' -OutFile $baseline
  if ((Get-FileHash $baseline).Hash -ne '243fc9150e138bc4423f3bfbd99891d975c1043358db35cbc34b93c7e55cc992') { throw 'Unexpected release digest' }
  $packages = @($baseline, $Candidate)
}
$originalPath = $env:PATH
foreach ($vsix in $packages) {
  $dir = Join-Path $env:RUNNER_TEMP ([IO.Path]::GetFileNameWithoutExtension($vsix))
  $env:WLC_COMPARE = if ($vsix -eq $Candidate) { "0" } else { "1" }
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
  $argsList = @("--user-data-dir=$dir/profile","--extensions-dir=$dir/extensions","--extensionDevelopmentPath=$dir/harness","--extensionTestsPath=$test","--disable-workspace-trust","--skip-welcome","--skip-release-notes","--disable-gpu","--no-sandbox","--disable-updates","--skip-add-to-recently-opened","--force-disable-user-env","$dir/work")
  $app = Start-Process "$CodeRoot/Code.exe" -ArgumentList ($argsList | ForEach-Object { '"'+$_+'"' }) -PassThru
  for ($i=0; $i -lt 24 -and !$app.WaitForExit(5000); $i++) {
    if (Test-Path "$dir/result.log") {
      if (Select-String -Path "$dir/result.log" -Pattern 'PASS|FAIL' -Quiet) { $app.WaitForExit(5000); break }
    } elseif ($i -gt 6) { break }
  }
  if (!$app.HasExited) {
    Write-Host "VS Code still running"
    $app.Kill($true)
    $app.WaitForExit()
  }
  $env:PATH = $originalPath
  Write-Host "$vsix exited $($app.ExitCode)"
  if (Test-Path "$dir/result.log") { Get-Content "$dir/result.log" }
  Get-ChildItem "$dir/profile/logs" -Recurse -Include '*Wasm Linux Containers.log','main.log','renderer.log','exthost.log','ptyhost.log' | ForEach-Object {
    Write-Host $_.Name
    Get-Content $_.FullName -Tail 8
  }
  if ($vsix -eq $Candidate) {
    $channel = Get-ChildItem "$dir/profile/logs" -Recurse -Filter '*Wasm Linux Containers.log' | Get-Content -Raw
    if (Select-String -Path "$dir/result.log" -SimpleMatch 'combined image without distro cache' -Quiet) {
      if (!($channel -match '同梱 Debian イメージを検証しました')) { throw 'Missing verified Debian image' }
    } elseif (!($channel -match 'Debian キャッシュの書き込み先') -or $channel -match 'private-cache-fixture') { throw 'Missing or unsafe Windows startup diagnostic' }
  }
  if ($vsix -eq $Candidate -and ($app.ExitCode -or !(Select-String -Path "$dir/result.log" -SimpleMatch '["PASS"]' -Quiet))) { throw 'Windows Start Linux failed' }
}
