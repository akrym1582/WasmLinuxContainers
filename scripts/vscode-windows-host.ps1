param([string]$CodeRoot, [string]$Candidate, [switch]$ComparePublished)
$ErrorActionPreference = 'Stop'

foreach ($version in @('0.0.5','0.0.6')) {
  $file = "$CodeRoot/$version.vsix"
  Invoke-WebRequest "https://github.com/akrym1582/WasmLinuxContainers/releases/download/v$version/wasm-linux-containers-browser-$version.vsix" -OutFile $file
  $sha = (Get-FileHash $file).Hash
  Write-Host "$version $sha"
  if ($version -eq '0.0.5' -and $sha -ne '85dc8e2e5134a12b8e959f9d988cfff15e7fc8d53b2518342863a0d134ff68cd') { throw 'bad 005' }
  if ($version -eq '0.0.6' -and $sha -ne 'd9b389c17d8e6406ce815023627c1cc412ad2b5005bcb8eb7d76ad386a6d9c88') { throw 'bad 006' }
}
$originalPath = $env:PATH
foreach ($mode in @('fresh','upgrade 日本語 OneDrive (Test)','blocked')) {
  $vsix = "$CodeRoot/0.0.6.vsix"
  $dir = Join-Path $env:RUNNER_TEMP $mode
  $env:WLC_MODE = $mode
  $env:WLC_RUN = $dir
  $env:UNKERNEL_CACHE_DIR = "$dir/distro"
  New-Item -ItemType Directory -Path "$dir/profile/User","$dir/work","$dir/harness" | Out-Null
  '{"extensions.autoUpdate":false,"extensions.autoCheckUpdates":false,"update.mode":"none","telemetry.telemetryLevel":"off","workbench.startupEditor":"none"}' | Set-Content "$dir/profile/User/settings.json"
  '{"name":"wlc-host","publisher":"wlc-test","version":"0.0.1","main":"./extension.cjs","engines":{"vscode":"^1.96.0"}}' | Set-Content "$dir/harness/package.json"
  'exports.activate=()=>{}' | Set-Content "$dir/harness/extension.cjs"
  'shared-content' | Set-Content "$dir/work/input"

  if ($mode -eq 'blocked') { 'blocked' | Set-Content $env:UNKERNEL_CACHE_DIR }
  if ($mode -like 'upgrade*') {
    & "$CodeRoot/bin/code.cmd" --user-data-dir "$dir/profile" --extensions-dir "$dir/extensions" --install-extension "$CodeRoot/0.0.5.vsix" --force
    if ($LASTEXITCODE) { throw '005' }
    $env:ELECTRON_RUN_AS_NODE = '1'
    & "$CodeRoot/Code.exe" "$PSScriptRoot/seed.cjs" | Out-Host
    if ($LASTEXITCODE) { throw 'seed' }
    $env:ELECTRON_RUN_AS_NODE = $null
  }
  & "$CodeRoot/bin/code.cmd" --user-data-dir "$dir/profile" --extensions-dir "$dir/extensions" --install-extension "$vsix" --force
  if ($LASTEXITCODE) { throw "Failed installation" }
  if ($mode -ne "fresh") { $env:PATH = $originalPath } else { $env:PATH = "$env:SystemRoot\System32;$env:SystemRoot" }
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
  if (($app.ExitCode -or !(Select-String -Path "$dir/result.log" -SimpleMatch '["PASS"]' -Quiet))) { throw 'Windows Start Linux failed' }
}
