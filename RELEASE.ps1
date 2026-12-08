<#
.SYNOPSIS
  Build the distribution zip and copy it to a drop folder (default Z:\).

.DESCRIPTION
  One command for a release: pack the whitelisted files, drop the archive at
  the destination, then verify the copy byte for byte. A zip that exists but
  differs from what was just built is the failure this guard exists for — a
  stale archive sitting in the drop folder looks exactly like a fresh one.

  The archive name carries the version from package.json AND the short commit
  it was built from, so a new build lands beside the old one instead of
  overwriting it silently:
  dsh-workspace-archive-age-<version>+<shortsha>.zip

  The commit is part of the name because the version alone is not unique. The
  version only changes when somebody edits package.json, so every build
  between two version bumps wrote the same filename — and a stale archive
  sitting in the drop folder is indistinguishable from a fresh one by name or
  size. The short SHA makes each build unique by construction.

.PARAMETER Destination
  Folder to drop the archive in. Defaults to Z:\.

.PARAMETER KeepLocal
  Also leave a copy next to the repository.

.PARAMETER Force
  Overwrite an existing archive with the same name. Without it, an existing
  file is a hard stop rather than an overwrite.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File RELEASE.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File RELEASE.ps1 -Destination 'D:\drops' -KeepLocal
#>
[CmdletBinding()]
param(
  [string]$Destination = 'Z:\',
  [switch]$KeepLocal,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$Name = 'dsh-workspace-archive-age'

if (-not $PSBoundParameters.ContainsKey('SourceDir')) { }
$SourceDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($SourceDir)) { $SourceDir = (Get-Location).Path }

function Write-Step($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Write-Ok($t) { Write-Host "   $t" -ForegroundColor Green }
function Write-Warn($t) { Write-Host "   $t" -ForegroundColor Yellow }

# ------------------------------------------------------------------- version
$pkgRaw = [IO.File]::ReadAllText((Join-Path $SourceDir 'package.json'), [System.Text.Encoding]::UTF8)
try { $pkg = $pkgRaw | ConvertFrom-Json }
catch { $pkg = ($pkgRaw.TrimStart([char]0xFEFF)) | ConvertFrom-Json }
$version = [string]$pkg.version
if ([string]::IsNullOrEmpty($version)) { throw 'package.json carries no version' }
Write-Ok "package : $Name $version  ($SourceDir)"

# ---------------------------------------------------------------------- build
# The build identity, so the archive name is unique by construction.
#
# A native command's stderr becomes an error record, and $ErrorActionPreference
# is 'Stop' in this script: git's warnings would abort the build before it
# packed anything. The preference is lowered for the call and restored after,
# and the exit code is checked explicitly rather than trusted.
$build = 'nogit'
$previousPreference = $ErrorActionPreference
try {
  $ErrorActionPreference = 'Continue'
  $sha = (& git -C $SourceDir rev-parse --short HEAD 2>$null | Select-Object -First 1)
  if ($LASTEXITCODE -eq 0 -and $sha) { $build = ([string]$sha).Trim() }
} catch {
  $build = 'nogit'
} finally {
  $ErrorActionPreference = $previousPreference
}
Write-Ok "build   : $build"

# ------------------------------------------------------------------ staging
$stage = Join-Path $env:TEMP "$Name-stage"
$zipName = "$Name-$version+$build.zip"
$zipPath = Join-Path $stage $zipName
Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $stage | Out-Null

Write-Step 'Packing the whitelist'
$manifest = @($pkg.files) + 'package.json'
# npm's files is a publish whitelist and always still ships package.json, so
# it is added explicitly. A glob entry is resolved against what is on disk.
$present = Get-ChildItem $SourceDir -Recurse -File -Force |
  ForEach-Object { $_.FullName.Substring($SourceDir.Length).TrimStart('\', '/') -replace '\\', '/' }
$copied = 0
$skipped = @()
foreach ($entry in ($manifest | Select-Object -Unique)) {
  if ($entry -like '*\**') {
    $re = '^' + (($entry -split '\*', 2 | ForEach-Object { [regex]::Escape($_) }) -join '[^/]+') + '$'
    foreach ($rel in ($present | Where-Object { $_ -match $re })) {
      $t = Join-Path $stage ($rel -replace '/', '\')
      New-Item -ItemType Directory -Force -Path (Split-Path $t) | Out-Null
      Copy-Item (Join-Path $SourceDir ($rel -replace '/', '\')) $t -Force
      $copied++
    }
    continue
  }
  $p = Join-Path $SourceDir ($entry -replace '/', '\')
  if (Test-Path $p) { Copy-Item $p $stage -Recurse -Force; $copied++ }
  else { $skipped += $entry }
}
if ($skipped.Count) { throw ("files manifest lists missing entries: " + ($skipped -join ', ')) }
Write-Ok "$copied files packed"

# Nothing from the working tree may ride along: archives of archives, VCS
# metadata, and scratch files are the usual stowaways.
$stowaways = Get-ChildItem $stage -Recurse -Force |
  Where-Object { $_.Name -eq '.git' -or $_.Name -like '*.bak' -or $_.Name -like 'tmp-*' -or $_.Name -like '_*' }
if ($stowaways) {
  $names = ($stowaways | ForEach-Object { $_.Name }) -join ', '
  throw "refusing to ship stowaways: $names"
}
Write-Ok 'no stowaways (no .git, *.bak, tmp-*, _*)'

$archive = Join-Path $stage 'out.zip'
Compress-Archive -Path "$stage\*" -DestinationPath $archive -CompressionLevel Optimal -Force
# Compress-Archive cannot write into the folder it is zipping.
$built = Join-Path $env:TEMP "$zipName"
Remove-Item $built -Force -ErrorAction SilentlyContinue
Move-Item $archive $built -Force
$size = [math]::Round((Get-Item $built).Length / 1KB, 1)
Write-Ok "archive : $zipName  ($size KB)"

# ------------------------------------------------------------------- deliver
Write-Step "Dropping into $Destination"
if (-not (Test-Path $Destination)) { New-Item -ItemType Directory -Force -Path $Destination | Out-Null }
$target = Join-Path $Destination $zipName
if ((Test-Path $target) -and -not $Force) {
  $existing = Get-Item $target
  throw ("$target already exists ($([math]::Round($existing.Length/1KB,1)) KB, $($existing.LastWriteTime.ToString('yyyy-MM-dd HH:mm'))). Re-run with -Force to replace it.")
}
Copy-Item $built $target -Force
Write-Ok "copied : $target"

# Byte-compare rather than trusting the copy: a truncated or half-written
# file at the destination is indistinguishable from a good one by name or size.
$h1 = (Get-FileHash -Algorithm SHA256 $built).Hash
$h2 = (Get-FileHash -Algorithm SHA256 $target).Hash
if ($h1 -ne $h2) {
  Remove-Item $target -Force
  throw 'copy verification failed (SHA-256 differs); the destination file was removed'
}
Write-Ok "verified: SHA-256 $($h1.Substring(0,16))… identical"

if ($KeepLocal) {
  $local = Join-Path (Split-Path -Parent $SourceDir) $zipName
  Copy-Item $built $local -Force
  Write-Ok "kept    : $local"
}

Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item $built -Force -ErrorAction SilentlyContinue

Write-Step 'Released'
Write-Host "   $target  ($size KB)"
Write-Host '   On the target machine: unzip, then' -ForegroundColor Cyan
Write-Host "     powershell -ExecutionPolicy Bypass -File INSTALL-Windows.ps1"
Write-Host '   then fully quit and restart DeepSeek Harness.'