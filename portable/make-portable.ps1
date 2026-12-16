# Build a one-click portable ZIP: portable DeepSeek Harness (copied from the local install) + board.
# Usage (from Source):  powershell -NoProfile -File .\portable\make-portable.ps1 [-OutDir <dir>] [-DshDir <dir>]
param(
  [string]$OutDir = (Split-Path (Split-Path $PSScriptRoot)),
  [string]$DshDir = (Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness')
)
$ErrorActionPreference = 'Stop'
$src = Split-Path $PSScriptRoot
$pkg = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $src 'package.json') | ConvertFrom-Json
$exe = Join-Path $DshDir 'DeepSeek Harness.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw "DeepSeek Harness not found: $DshDir" }
$dshVer = (Get-Item -LiteralPath $exe).VersionInfo.FileVersion
$name = "DSH-Logic-Whiteboard-$($pkg.version)-Portable-DSH-$dshVer"
$stage = Join-Path $env:TEMP ('dsh-p-' + [guid]::NewGuid().ToString('N').Substring(0,6))
if (Test-Path -LiteralPath $stage) { cmd /c "rmdir /s /q `"\\?\$stage`"" }
New-Item -ItemType Directory -Path $stage | Out-Null

# 1. Portable DSH (program files only - no user profile, credentials or sessions).
$app = Join-Path $stage 'app\DeepSeek Harness'
New-Item -ItemType Directory -Path $app -Force | Out-Null
robocopy $DshDir $app /E /NFL /NDL /NJH /NJS /NP /XF 'Uninstall DeepSeek Harness.exe' | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed: $LASTEXITCODE" }

# 2. Board install files (same list install.cjs copies) + launcher.
$board = Join-Path $stage 'board'
New-Item -ItemType Directory -Path $board | Out-Null
$files = @(& (Join-Path $DshDir 'resources\runtime\primary-runtime\dependencies\node\bin\node.exe') -e "console.log(require(process.argv[1]).files.join('\n'))" (Join-Path $src 'install.cjs'))
if ($LASTEXITCODE -ne 0 -or $files.Count -lt 20) { throw 'Bad file list' }
foreach ($f in $files + @('install.cjs','Install.cmd','Disable.cmd','Check.cmd','Commands.cmd','check-registration.cjs','README.md')) {
  Copy-Item -LiteralPath (Join-Path $src $f) -Destination $board
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'portable-launch.cjs') -Destination $board
foreach ($f in Get-ChildItem -LiteralPath $PSScriptRoot -File | Where-Object { $_.Extension -in '.cmd','.txt' }) {
  Copy-Item -LiteralPath $f.FullName -Destination $stage
}

# 3. Safety scan: no personal data in the staged board files.
foreach ($f in Get-ChildItem -LiteralPath $board -File) {
  if (Select-String -LiteralPath $f.FullName -Pattern 'BEGIN PRIVATE KEY|sk-[A-Za-z0-9]{25,}|\.credentials\.yaml' -Quiet) { throw "Inspect $($f.Name)" }
}

# 4. Zip (7-Zip when available: faster and Zip64-safe).
$zip = Join-Path $OutDir "$name.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
$7z = 'C:\Program Files\7-Zip\7z.exe'
if (Test-Path -LiteralPath $7z) {
  & $7z a -tzip -mx=5 -mcu=on $zip (Join-Path $stage '*') | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "7z failed: $LASTEXITCODE" }
} else {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip, [IO.Compression.CompressionLevel]::Optimal, $false)
}
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
Set-Content -LiteralPath "$zip.sha256" -Encoding ascii -Value "$hash  $([IO.Path]::GetFileName($zip))"
cmd /c "rmdir /s /q `"\\?\$stage`""
Get-Item -LiteralPath $zip | Select-Object FullName, @{n='MB';e={[math]::Round($_.Length/1MB)}}
$hash
