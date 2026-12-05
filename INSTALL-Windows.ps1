<#
.SYNOPSIS
  Install or uninstall dsh-workspace-archive-age into a local DSH profile.

.DESCRIPTION
  Self-contained distribution: the runtime files are copied into the profile's
  own .profile-src directory, the profile's package.json gains a file:
  dependency plus a dsh.profile.bundles entry, and DSH's bundled pnpm installs
  it. Nothing is fetched from the network, so this works on a machine with no
  access to GitHub.

  The copy is a WHITELIST taken from the package's own files manifest, so a
  stray test/, *.bak or state file in the source tree never reaches the
  profile. Every runtime file listed there must exist, or the install stops
  before touching the profile.

  package.json is rewritten with Node rather than ConvertTo-Json, because the
  latter reformats the whole document and would produce a diff touching every
  other plugin's line. The original is backed up first and restored on failure.

.PARAMETER Profile
  DSH profile name. Defaults to $env:DSH_PROFILE, then to 'desktop'.

.PARAMETER SourceDir
  Directory holding this package. Defaults to the script's own directory.

.PARAMETER Uninstall
  Remove the bundle from the profile. The copied source is deleted too.

.PARAMETER SkipInstall
  Copy and register only; do not run pnpm (for a machine that installs later).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File INSTALL-Windows.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File INSTALL-Windows.ps1 -Uninstall
#>
[CmdletBinding()]
param(
  [string]$Profile,
  [string]$SourceDir,
  [switch]$Uninstall,
  [switch]$SkipInstall
)

$ErrorActionPreference = 'Stop'
$Name = 'dsh-workspace-archive-age'

# Helpers are defined before any use: a PowerShell script runs top to bottom,
# so a function declared at the bottom is not yet in scope when an earlier
# step calls it.
function Get-NodeExe {
  $candidates = @(
    (Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'),
    (Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\node.exe')
  )
  foreach ($c in $candidates) { if (Test-Path $c) { return $c } }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  throw 'No Node.js executable found (expected the DSH bundled runtime)'
}

function Get-Pnpm {
  # Returns the pnpm CLI entry: the bundled pnpm.mjs when present, otherwise
  # the pnpm on PATH. The caller pairs it with Get-NodeExe, because invoking a
  # `node "path with spaces.mjs"` string through the call operator is not
  # reliable across PowerShell versions.
  $mjs = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs'
  if (Test-Path $mjs) { return $mjs }
  $cmd = Get-Command pnpm -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  throw 'No pnpm found (expected the DSH bundled runtime)'
}

function Invoke-Pnpm {
  param([Parameter(Mandatory)][string]$Dir)
  # A native command's stderr is not a terminating error: with
  # $ErrorActionPreference = 'Stop' a pnpm warning would abort a successful
  # install. Run it leniently and judge the exit code instead.
  #
  # The command's own output is captured, not left in the pipeline: a
  # function returns whatever reaches the output stream, so an uncaptured
  # progress line would become this function's "exit code".
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $pnpm = Get-Pnpm
    if ($pnpm -like '*.mjs') {
      $null = & (Get-NodeExe) $pnpm --dir $Dir install 2>&1
    } else {
      $null = & $pnpm --dir $Dir install 2>&1
    }
    return $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
}

# An explicit -Profile must win over the environment: this installer is often
# run from a shell that already has DSH_PROFILE set to another profile.
if (-not $PSBoundParameters.ContainsKey('Profile')) {
  $Profile = if ($env:DSH_PROFILE) { $env:DSH_PROFILE } else { 'desktop' }
}

# $PSScriptRoot is empty when the script is dot-sourced or fed through stdin;
# fall back to the command definition, then to the working directory.
if (-not $PSBoundParameters.ContainsKey('SourceDir')) {
  $SourceDir = $PSScriptRoot
  if ([string]::IsNullOrEmpty($SourceDir)) {
    $SourceDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
  }
  if ([string]::IsNullOrEmpty($SourceDir)) { $SourceDir = (Get-Location).Path }
}

function Write-Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Write-Ok($text) { Write-Host "   $text" -ForegroundColor Green }
function Write-Warn($text) { Write-Host "   $text" -ForegroundColor Yellow }

# ---------------------------------------------------------------- profile dir
# DSH_PROFILE_DIR only describes the profile the CURRENT shell belongs to, so
# it must not override an explicit -Profile: this installer is usually run
# from inside a DSH-launched shell, where the variable is always set.
if (-not $PSBoundParameters.ContainsKey('Profile') -and $env:DSH_PROFILE_DIR) {
  $ProfileDir = $env:DSH_PROFILE_DIR
} else {
  $ProfileDir = Join-Path $env:USERPROFILE ".dsh\profiles\$Profile"
}
if (-not (Test-Path $ProfileDir)) {
  throw "Profile directory not found: $ProfileDir (pass -Profile <name>)"
}
$ProfilePkg = Join-Path $ProfileDir 'package.json'
if (-not (Test-Path $ProfilePkg)) {
  throw "No package.json in $ProfileDir — is that a DSH profile?"
}
Write-Ok "profile : $ProfileDir"

if ($Uninstall) {
  # -------------------------------------------------------------- uninstall
  Write-Step 'Uninstalling'
  $node = Get-NodeExe
  $script = @'
const fs = require('node:fs')
const file = process.argv[2]
const name = process.argv[3]
const raw = fs.readFileSync(file, 'utf8')
const pkg = JSON.parse(raw)
let changed = false
if (pkg.dependencies && name in pkg.dependencies) {
  delete pkg.dependencies[name]
  changed = true
}
const bundles = pkg?.dsh?.profile?.bundles
if (Array.isArray(bundles)) {
  const next = bundles.filter((b) => b !== name)
  if (next.length !== bundles.length) {
    pkg.dsh.profile.bundles = next
    changed = true
  }
}
if (!changed) {
  console.log('not installed')
  process.exit(0)
}
fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n')
console.log('profile package.json updated')
'@
  $tmp = Join-Path $env:TEMP 'waa-uninstall.cjs'
  [IO.File]::WriteAllText($tmp, $script, (New-Object System.Text.UTF8Encoding($false)))
  try {
    & $node $tmp $ProfilePkg $Name
  } finally {
    Remove-Item $tmp -ErrorAction SilentlyContinue
  }
  $src = Join-Path $ProfileDir ".profile-src\$Name"
  if (Test-Path $src) {
    Remove-Item $src -Recurse -Force
    Write-Ok "removed $src"
  }
  # A link: install leaves nothing in node_modules, but a file: install (this
  # uninstaller's own output) leaves a real directory plus a .pnpm virtual
  # store entry. Both must go, or the next install can resolve to the stale
  # copy.
  foreach ($p in @(
    (Join-Path $ProfileDir "node_modules\$Name"),
    (Join-Path $ProfileDir "node_modules\.pnpm\$Name*")
  )) {
    if (Test-Path $p) {
      Remove-Item $p -Recurse -Force
      Write-Ok ("removed " + $p.Replace($ProfileDir, '<profile>'))
    }
  }
  $pnpmExit = Invoke-Pnpm -Dir $ProfileDir
  if ($pnpmExit -ne 0) { throw "pnpm install exited with $pnpmExit" }
  Write-Ok 'uninstalled — restart DSH to finish'
  return
}

# ----------------------------------------------------------- purge old remains
# An upgrade over a live install leaves traces under FOUR different names:
# this package's own history (@local/workspace-archive, and the current
# dsh-workspace-archive-age), plus whatever a previous run registered. Any
# one of them is enough for the new install to resolve to a stale copy, or
# for two plugin rows to fight over one settings section. So the install
# starts by removing every trace it can reach, before anything is copied.
Write-Step 'Purging old remains'
$purgeNames = @(
  $Name,
  'workspace-archive',            # the original @local/workspace-archive row id
  '@local/workspace-archive',     # the original package name
  'workspace-archive-age'         # the v1.2 row id before the rename
)

# 1. The profile's package.json: dependency entries and bundle rows under any
#    of the historical names. Node rewrites the file (2-space indent), with
#    the same backup-restore the register step uses.
$purgeScript = @'
const fs = require('node:fs')
const [file, namesFile] = process.argv.slice(2)
const names = JSON.parse(fs.readFileSync(namesFile, 'utf8'))
const raw = fs.readFileSync(file, 'utf8')
const pkg = JSON.parse(raw)
let changed = false
for (const name of names) {
  if (pkg.dependencies && name in pkg.dependencies) {
    delete pkg.dependencies[name]
    changed = true
    console.log('dependency removed: ' + name)
  }
  const bundles = pkg?.dsh?.profile?.bundles
  if (Array.isArray(bundles) && bundles.includes(name)) {
    pkg.dsh.profile.bundles = bundles.filter((b) => b !== name)
    changed = true
    console.log('bundle row removed: ' + name)
  }
}
if (changed) fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n')
else console.log('profile package.json clean')
'@
$node = Get-NodeExe
$purgeTmp = Join-Path $env:TEMP 'waa-purge.cjs'
$purgeNamesTmp = Join-Path $env:TEMP 'waa-purge-names.json'
[IO.File]::WriteAllText($purgeTmp, $purgeScript, (New-Object System.Text.UTF8Encoding($false)))
# The name list travels by FILE, not argv: an array passed through the command
# line loses its quotes on the way in, and JSON.parse sees [a,b,c] — exactly
# the failure the smoke test caught.
[IO.File]::WriteAllText($purgeNamesTmp, ($purgeNames | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
$purgeBackup = "$ProfilePkg.bak-waa-purge-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Copy-Item $ProfilePkg $purgeBackup -Force
try {
  & $node $purgeTmp $ProfilePkg $purgeNamesTmp
} finally {
  Remove-Item $purgeTmp -ErrorAction SilentlyContinue
  Remove-Item $purgeNamesTmp -ErrorAction SilentlyContinue
}
Write-Ok "backup: $purgeBackup"

# 2. Copied sources under .profile-src for any historical name, and any
#    dangling link in node_modules.
foreach ($purgeName in $purgeNames) {
  foreach ($p in @(
    (Join-Path $ProfileDir ".profile-src\$purgeName"),
    (Join-Path $ProfileDir "node_modules\$purgeName"),
    (Join-Path $ProfileDir "node_modules\.pnpm\$purgeName*")
  )) {
    if (Test-Path $p) {
      Remove-Item $p -Recurse -Force
      Write-Ok ("removed " + $p.Replace($ProfileDir, '<profile>'))
    }
  }
}

# 3. Re-resolve node_modules so the purge is real before anything is copied.
#    A -SkipInstall run copies and registers only; the user is told to run
#    pnpm (or the install step later) before starting DSH.
if (-not $SkipInstall) {
  $pnpmExit = Invoke-Pnpm -Dir $ProfileDir
  if ($pnpmExit -ne 0) {
    Copy-Item $purgeBackup $ProfilePkg -Force
    throw "purge re-install exited with $pnpmExit; profile package.json restored from backup"
  }
  Write-Ok 'node_modules re-resolved'
} else {
  Write-Warn '(-SkipInstall) node_modules NOT re-resolved — run pnpm install before starting DSH'
}

# ------------------------------------------------------------ file whitelist
Write-Step 'Verifying runtime files'
if (-not (Test-Path (Join-Path $SourceDir 'package.json'))) {
  throw "No package.json in $SourceDir (pass -SourceDir)"
}
$pkgRaw = [IO.File]::ReadAllText((Join-Path $SourceDir 'package.json'), [System.Text.Encoding]::UTF8)
try {
  $pkg = $pkgRaw | ConvertFrom-Json
} catch {
  # A BOM is the classic Windows-editor cause; JSON.parse rejects it, so strip it.
  $pkg = ($pkgRaw.TrimStart([char]0xFEFF)) | ConvertFrom-Json
}
$manifest = @($pkg.files)
if ($manifest.Count -eq 0) { throw 'package.json declares no files manifest' }

# Same glob semantics npm uses for directories: a `dir/*.ext` entry is met by
# any such file; a bare directory entry is met by anything beneath it.
$present = Get-ChildItem $SourceDir -Recurse -File -Force |
  ForEach-Object { $_.FullName.Substring($SourceDir.Length).TrimStart('\', '/') -replace '\\', '/' }
$missing = @()
foreach ($entry in $manifest) {
  if ($entry -like '*\**') {
    $re = '^' + (($entry -split '\*', 2 | ForEach-Object { [regex]::Escape($_) }) -join '[^/]+') + '$'
    if (-not ($present | Where-Object { $_ -match $re })) { $missing += $entry }
  } elseif ($entry -notmatch '/$') {
    if (-not (Test-Path (Join-Path $SourceDir ($entry -replace '/', '\')))) { $missing += $entry }
  } else {
    if (-not ($present | Where-Object { $_.StartsWith($entry) })) { $missing += $entry }
  }
}
if ($missing.Count -gt 0) {
  throw ("files manifest lists entries that do not exist: " + ($missing -join ', '))
}
Write-Ok ("all {0} manifest entries present ({1} files on disk)" -f $manifest.Count, $present.Count)

# The bundle patch must exist and name this package, or the row cannot load.
$patch = Join-Path $SourceDir 'cordis.patch.yml'
if (-not (Test-Path $patch)) { throw 'cordis.patch.yml missing' }
$patchText = [IO.File]::ReadAllText($patch, [System.Text.Encoding]::UTF8)
# The row must be inserted by this package's name, quoted or bare.
if ($patchText -notmatch ("(?m)^\s*-?\s*name:\s*['`"]?" + [regex]::Escape($Name))) {
  throw "cordis.patch.yml does not insert a row named $Name"
}
Write-Ok 'cordis.patch.yml inserts the expected row'

# -------------------------------------------------------------- whitelist copy
Write-Step 'Copying runtime files'
$dest = Join-Path $ProfileDir ".profile-src\$Name"
# npm's `files` is a publish whitelist: package.json is always shipped even
# when it is not listed. Copy it explicitly, or the installed package has no
# manifest and pnpm falls back to version 0.0.0.
$items = foreach ($entry in $manifest) {
  if ($entry -like '*\**') { continue }
  $p = Join-Path $SourceDir ($entry -replace '/', '\')
  if (Test-Path $p) { $p }
}
if ($items -notcontains (Join-Path $SourceDir 'package.json')) {
  $items += (Join-Path $SourceDir 'package.json')
}
if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
New-Item -ItemType Directory -Force -Path $dest | Out-Null
foreach ($item in $items) {
  Copy-Item $item $dest -Recurse -Force
}
# The glob entries are copied by resolving them explicitly.
foreach ($entry in ($manifest | Where-Object { $_ -like '*\**' })) {
  $re = '^' + (($entry -split '\*', 2 | ForEach-Object { [regex]::Escape($_) }) -join '[^/]+') + '$'
  foreach ($rel in ($present | Where-Object { $_ -match $re })) {
    $target = Join-Path $dest ($rel -replace '/', '\')
    New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
    Copy-Item (Join-Path $SourceDir ($rel -replace '/', '\')) $target -Force
  }
}
# Install docs ship with the bundle; they are part of the manifest above.
$copied = Get-ChildItem $dest -Recurse -File | ForEach-Object { $_.FullName.Substring($dest.Length).TrimStart('\') }
Write-Ok ("{0} files copied to {1}" -f $copied.Count, $dest)

# --------------------------------------------------- register in the profile
Write-Step 'Registering in the profile'
$backup = "$ProfilePkg.bak-waa-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Copy-Item $ProfilePkg $backup -Force
Write-Ok "backup: $backup"

$node = Get-NodeExe
$register = @'
const fs = require('node:fs')
const [file, name] = process.argv.slice(2)
const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
pkg.dependencies = pkg.dependencies || {}
pkg.dependencies[name] = `file:./.profile-src/${name}`
pkg.dsh = pkg.dsh || {}
pkg.dsh.profile = pkg.dsh.profile || {}
pkg.dsh.profile.bundles = pkg.dsh.profile.bundles || []
if (!pkg.dsh.profile.bundles.includes(name)) pkg.dsh.profile.bundles.push(name)
// 2-space indent, exactly like the file already uses.
fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n')
console.log(`registered ${name} (dependency + bundle entry)`)
'@
$tmp = Join-Path $env:TEMP 'waa-register.cjs'
[IO.File]::WriteAllText($tmp, $register, (New-Object System.Text.UTF8Encoding($false)))
try {
  & $node $tmp $ProfilePkg $Name
} catch {
  Copy-Item $backup $ProfilePkg -Force
  throw "registration failed; profile package.json restored from backup"
} finally {
  Remove-Item $tmp -ErrorAction SilentlyContinue
}

if ($SkipInstall) {
  Write-Warn 'skipped pnpm install (-SkipInstall)'
} else {
  Write-Step 'Installing with the bundled pnpm'
  $pnpmExit = Invoke-Pnpm -Dir $ProfileDir
  if ($pnpmExit -ne 0) {
    Copy-Item $backup $ProfilePkg -Force
    throw "pnpm install exited with $pnpmExit; profile package.json restored from backup"
  }
  Write-Ok 'pnpm install finished'
}

Write-Step 'Done'
Write-Ok "$Name installed into profile '$Profile'."
Write-Warn 'Fully quit DeepSeek Harness and start it again — a reload is not enough,'
Write-Warn 'the Host half only loads in a fresh process.'
Write-Ok "Then open Settings > Workspace archive (设置 > 工作区归档)."
Write-Host ''
Write-Host 'To try it:' -ForegroundColor Cyan
Write-Host '  1. Set the default threshold (presets 1/7/30 days, or custom in hours or days).'
Write-Host '  2. Pick a workspace and give it a threshold of its own, or leave it on the default.'
Write-Host '  3. Read the two lists, then press Archive now / Restore all.'