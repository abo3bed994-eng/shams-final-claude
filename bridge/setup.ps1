# Shams Tex <-> Al-Muhtaseb bridge: install or update on Windows Server.
# Run in PowerShell as Administrator:
#   [Net.ServicePointManager]::SecurityProtocol='Tls12'; irm https://raw.githubusercontent.com/abo3bed994-eng/shams-final-claude/main/bridge/setup.ps1 | iex
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$dest = 'C:\ShamsTexBridge'
$task = 'ShamsTex Muhtaseb Bridge'
$tmp = Join-Path $env:TEMP 'shamstex-bridge-setup'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Path $tmp | Out-Null
New-Item -ItemType Directory -Path $dest -Force | Out-Null

# Stop a running copy before updating files.
$wasRunning = $false
$t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
if ($t -and $t.State -eq 'Running') { $wasRunning = $true; Stop-ScheduledTask -TaskName $task }
$pidFile = Join-Path $dest 'logs\bridge.pid'
if (Test-Path $pidFile) {
  $old = Get-Content $pidFile -ErrorAction SilentlyContinue
  if ($old) { Stop-Process -Id ([int]$old) -Force -ErrorAction SilentlyContinue }
  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}

Write-Host '1/3 Downloading the bridge...'
$zip = Join-Path $tmp 'repo.zip'
Invoke-WebRequest 'https://codeload.github.com/abo3bed994-eng/shams-final-claude/zip/refs/heads/main' -OutFile $zip -UseBasicParsing
Expand-Archive $zip -DestinationPath $tmp -Force
$src = Get-ChildItem $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'bridge\package.json') } | Select-Object -First 1
if (-not $src) { throw 'bridge folder not found in download' }
$srcBridge = Join-Path $src.FullName 'bridge'
# Never overwrite the user's own files (config.json, serviceAccount.json, logs).
if (Test-Path (Join-Path $dest 'src')) { Remove-Item (Join-Path $dest 'src') -Recurse -Force }
Get-ChildItem $srcBridge | Where-Object { $_.Name -notin @('config.json', 'serviceAccount.json', 'logs', 'node_modules', 'test') } | ForEach-Object {
  Copy-Item $_.FullName -Destination $dest -Recurse -Force
}

Write-Host '2/3 Downloading Node.js 24 (portable)...'
$nodeExe = Join-Path $dest 'node\node.exe'
$needNode = $true
if (Test-Path $nodeExe) { $v = & $nodeExe -v; if ($v -like 'v24.*') { $needNode = $false } }
if ($needNode) {
  $sums = (Invoke-WebRequest 'https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt' -UseBasicParsing).Content
  $line = ($sums -split "`n") | Where-Object { $_ -match 'node-v24\.[0-9.]+-win-x64\.zip$' } | Select-Object -First 1
  $parts = $line.Trim() -split '\s+'
  $hash = $parts[0]; $name = $parts[1]
  $nodeZip = Join-Path $tmp $name
  Invoke-WebRequest "https://nodejs.org/dist/latest-v24.x/$name" -OutFile $nodeZip -UseBasicParsing
  if ((Get-FileHash $nodeZip -Algorithm SHA256).Hash.ToLower() -ne $hash.ToLower()) { throw 'Node.js download checksum mismatch' }
  Expand-Archive $nodeZip -DestinationPath $tmp -Force
  if (Test-Path (Join-Path $dest 'node')) { Remove-Item (Join-Path $dest 'node') -Recurse -Force }
  Move-Item (Join-Path $tmp ($name -replace '\.zip$', '')) (Join-Path $dest 'node')
}

Write-Host '3/3 Installing libraries...'
Push-Location $dest
# Some libraries run 'node' while installing: put the bundled Node.js first on PATH.
$env:Path = (Join-Path $dest 'node') + ';' + $env:Path
# Remove leftovers of a failed earlier install.
if (Test-Path (Join-Path $dest 'node_modules')) { cmd /c rmdir /s /q (Join-Path $dest 'node_modules') }
& $nodeExe (Join-Path $dest 'node\node_modules\npm\bin\npm-cli.js') ci --omit=dev --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'npm install failed' }
Pop-Location

if (-not (Test-Path (Join-Path $dest 'config.json'))) { Copy-Item (Join-Path $dest 'config.example.json') (Join-Path $dest 'config.json') }
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
if ($wasRunning) { Start-ScheduledTask -TaskName $task; Write-Host 'Bridge restarted with the new version.' }

Write-Host ''
Write-Host "Installed in $dest"
Write-Host 'Next: put serviceAccount.json in that folder, fill config.json, then run check.bat'
