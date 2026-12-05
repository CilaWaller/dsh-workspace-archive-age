# Install on another machine (self-contained, no network)

This package needs no npm registry and no GitHub access: the runtime files are
copied into the profile's own `.profile-src` directory and registered locally.

## Windows

```powershell
# 1. Unzip somewhere, e.g. C:\dsh-pkgs\dsh-workspace-archive-age
# 2. Run the installer (it picks the profile from $env:DSH_PROFILE, else desktop)
powershell -ExecutionPolicy Bypass -File INSTALL-Windows.ps1

# Other profile:
powershell -ExecutionPolicy Bypass -File INSTALL-Windows.ps1 -Profile web

# Copy and register only, without running pnpm:
powershell -ExecutionPolicy Bypass -File INSTALL-Windows.ps1 -SkipInstall

# Remove it again:
powershell -ExecutionPolicy Bypass -File INSTALL-Windows.ps1 -Uninstall
```

## What the installer does

1. **Verifies the runtime files** against `package.json`'s `files` manifest —
   every entry must exist, or it stops before touching the profile.
2. **Copies by whitelist**, not the whole directory, so a stray `test/`,
   `*.bak`, or state file never reaches the profile.
3. **Backs up the profile's `package.json`**, then registers the bundle with
   Node (2-space indent preserved) — a `file:` dependency plus a
   `dsh.profile.bundles` entry. On any failure the backup is restored.
4. **Installs with DSH's own bundled pnpm** (`~/.dsh/dsh-runtimes/...`), so no
   global Node/pnpm is required.

Then **fully quit DeepSeek Harness and start it again** — a reload is not
enough, the Host half only loads in a fresh process.

## Requirements

- DeepSeek Harness 0.2.x with the Web GUI.
- Windows. The installer is PowerShell 5.1 compatible.
- The target profile must already exist (the installer refuses a directory
  without a `package.json`).

## Uninstall

```powershell
powershell -ExecutionPolicy Bypass -File INSTALL-Windows.ps1 -Uninstall
```

Removes the dependency and bundle entry from the profile, deletes the copied
source under `.profile-src`, and re-runs pnpm install. Your saved thresholds
go with it, because they live in that row's config.

## Verify it worked

1. Open **Settings → Workspace archive** (`设置 → 工作区归档`).
2. The section shows the default threshold, a workspace picker, and two lists.
3. With Inspect available:
   ```
   cordis_inspect_query({ platform: 'client', provider: 'Slots', method: 'listSubTree' })
   ```
   and search the result for `workspace-archive-age` — the section's id must be
   among the `settings.section` occupants.