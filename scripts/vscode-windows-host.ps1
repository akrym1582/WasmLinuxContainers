param([string]$CodeRoot, [string]$Candidate, [switch]$ComparePublished)
$ErrorActionPreference = 'Stop'

$url='https://github.com/pithings/unkernel/releases/download/v0.3.0-261211-8c60aa6/distros.json'
$response=Invoke-WebRequest $url
$entry=($response.Content | ConvertFrom-Json).distros | Where-Object name -eq 'debian'
Write-Host "Manifest HTTP $($response.StatusCode) $($entry.sha256)"
foreach ($version in @('0.0.5','0.0.7')) {
  $file = "$CodeRoot/$version.vsix"
  Invoke-WebRequest "https://github.com/akrym1582/WasmLinuxContainers/releases/download/v$version/wasm-linux-containers-browser-$version.vsix" -OutFile $file
  $sha = (Get-FileHash $file).Hash
  Write-Host "$version $sha"
  if ($version -eq '0.0.7' -and $sha -ne 'a5b4ead3fdc1071bedb10a8ac0455aaf0f53e4bb28706c4767d0f071b02f52c8') { throw 'bad 007' }
  if ($version -eq '0.0.5' -and $sha -ne '85dc8e2e5134a12b8e959f9d988cfff15e7fc8d53b2518342863a0d134ff68cd') { throw 'bad 005' }
}
$originalPath = $env:PATH
foreach ($mode in @('control','fresh','upgrade 日本語 OneDrive (Test)')) {
  $vsix = if ($mode -eq "control") { "$CodeRoot/0.0.7.vsix" } else { $Candidate }
  $dir = Join-Path $env:RUNNER_TEMP $mode
  $env:WLC_MODE = $mode
  $env:WLC_RUN = $dir
  $env:UNKERNEL_CACHE_DIR = "$dir/distro"
  New-Item -ItemType Directory -Path "$dir/profile/User","$dir/work","$dir/harness" | Out-Null
  '{"extensions.autoUpdate":false,"extensions.autoCheckUpdates":false,"update.mode":"none","telemetry.telemetryLevel":"off","workbench.startupEditor":"none"}' | Set-Content "$dir/profile/User/settings.json"
  '{"name":"wlc-host","publisher":"wlc-test","version":"0.0.1","main":"./extension.cjs","engines":{"vscode":"^1.96.0"}}' | Set-Content "$dir/harness/package.json"
  'exports.activate=()=>{}' | Set-Content "$dir/harness/extension.cjs"
  'shared-content' | Set-Content "$dir/work/input"

  if ($mode -like 'upgrade*') {
    & "$CodeRoot/bin/code.cmd" --user-data-dir "$dir/profile" --extensions-dir "$dir/extensions" --install-extension "$CodeRoot/0.0.5.vsix" --force
    if ($LASTEXITCODE) { throw '005' }
    $env:ELECTRON_RUN_AS_NODE = '1'
    & "$CodeRoot/Code.exe" "$PSScriptRoot/seed.cjs" | Out-Host
    if ($LASTEXITCODE) { throw 'seed' }
    $env:ELECTRON_RUN_AS_NODE = $null
    $disk = (Get-ChildItem "$dir/profile/User/globalStorage" -Recurse -Filter data.img).FullName
    $before = (Get-FileHash $disk).Hash
    $cacheFile = (Get-ChildItem "$dir/distro" -Recurse -Filter debian.erofs).FullName
    $beforeCache = (Get-FileHash $cacheFile).Hash
  }
  & "$CodeRoot/bin/code.cmd" --user-data-dir "$dir/profile" --extensions-dir "$dir/extensions" --install-extension "$vsix" --force
  if ($LASTEXITCODE) { throw "Failed installation" }
  $image = (Get-ChildItem "$dir/extensions/*-0.0.7/out/browser-web/debian.erofs").FullName
  (Get-Item $image).IsReadOnly = $true
  if ((Get-FileHash $image).Hash -ne '15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78') {throw 'image'}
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
  $channel = Get-ChildItem "$dir/profile/logs" -Recurse -Filter '*Wasm Linux Containers.log' | Get-Content -Raw
  if ($mode -eq "control") {
    if (!($channel -match "イメージ一覧の取得失敗")) { throw 'expected manifest failure' }
  } else {
    if (!($channel -match "同梱 Debian イメージを検証しました")) { throw 'missing image verification' }
    if ((Get-FileHash $image).Hash -ne '15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78') {throw 'changed image'}
    Write-Host 'Read-only bundled EROFS unchanged'
  }
  if ($mode -like 'upgrade*') {
    if ($before -ne (Get-FileHash $disk).Hash -or $beforeCache -ne (Get-FileHash $cacheFile).Hash) { throw 'changed stored data' }
    Write-Host 'Preserved data.img and debian.erofs SHA-256'
  }
  if (($app.ExitCode -or !(Select-String -Path "$dir/result.log" -SimpleMatch '["PASS"]' -Quiet))) { throw 'Windows Start Linux failed' }
}
