# dsh-workspace-archive-age

One-click archive / restore for DeepSeek Harness workspace conversations, with **one configurable idle-age threshold**.

DeepSeek Harness ships archiving as a per-session action and refuses to archive a session that still has running work — a turn, subagent descendants, owned background jobs, or an active schedule. This plugin adds the missing aggregate, scoped by workspace:

- **set the threshold once**: how long a conversation must be idle before one-click archive may take it — presets like 1 / 7 / 30 days, or a custom amount in hours or days from 1 hour to 1 year;
- **pick one workspace** and see, per conversation, whether it is archivable (idle past the threshold and not running) or already archived, each with its idle age;
- **archive in one click** every qualifying conversation, or **restore in one click** every archived conversation of that workspace.

Archiving is always reversible and never deletes anything: it calls the built-in workspace archive/unarchive verbs, which keep the session log, the workspace membership, and the manual order — restoring returns a conversation to its recorded position.

The archive goes through the UI layer's own verb, so archiving the conversation you are currently reading moves the main view away from it instead of leaving you on a conversation that is now archived and unopenable.

## Install

Requires DeepSeek Harness with the Web GUI.

```bash
dsh plugin add github:CilaWaller/dsh-workspace-archive-age
```

Offline install: the repository ships `INSTALL-Windows.ps1`, which installs into any local DSH profile without network access. It **purges every trace of previous versions first** — the profile dependency and bundle row under any historical name (including the original `@local/workspace-archive`), the `.profile-src` copy, the `node_modules` link and its `.pnpm` virtual store — then copies, registers and installs. An upgrade can never resolve to stale code. See `INSTALL.md`.

## Use

1. Restart DSH after installing (the Host half must load in a fresh process).
2. Open **Settings → Workspace archive** (`工作区归档`) — the section sits after the shipped ones in the settings navigation.
3. **Archive idle age** — presets 1 / 7 / 30 days, or a custom amount in hours or days (1 hour – 1 year). Save. The threshold lives in your profile configuration, so it survives a restart, another browser, and another machine on the same profile.
4. Choose the workspace, read the two lists, then press **Archive now** / **Restore all**. A running batch shows a `done / total` counter on the button; the outcome — how many succeeded and, per conversation, why one failed — is reported under the buttons.

The threshold is measured in hours, and the panel recomputes it every minute while it stays open — a conversation that crosses the line appears in the archivable list on its own.

## What is archived

A conversation qualifies only when **all** of these hold:

- it is a member of the selected workspace and is not already archived;
- its last activity is older than the threshold;
- it has no running work — the Host enforces this independently and refuses with `workspace/session-active`, so a conversation that starts running between the list and your click is skipped and reported, never archived;
- it is neither a "New session" placeholder nor a subagent conversation.

Conversations that are busy, recent, pinned-visible in the list, or already archived are simply not offered.

## Files

| File | Role |
|---|---|
| `index.js` | Host half: the `workspaceArchiveSettings` service and the config-editor write path |
| `methods.js` | Remote method table shared by Host and Client, so a method can never be declared without an implementation |
| `typert.host.js` | Typert manifest built from `methods.js` |
| `client.js` | Browser half: the settings section, the threshold editor, and the two one-click actions |
| `cordis.patch.yml` | Bundle patch: the plugin row and its config default |
| `locale/*.json` | English and Simplified Chinese copy, plus plugin display metadata |
| `docs/DETAIL.md` | The detail document Plugin Manager renders for this bundle |
| `icon.svg` / `assets/icon-180.png` | Plugin Manager icon and the storefront bitmap |
| `INSTALL-Windows.ps1` / `INSTALL.md` | Offline installer with a full purge of previous versions |
| `RELEASE.ps1` | Maintainer tool: pack, drop into a folder, verify the copy |
| `test/audit.cjs` | Source-contract check (`npm test`) |

## Tests

```bash
npm test
```

`test/audit.cjs` is a source-contract check, not a unit test: it asserts that
the source still says what the behaviour depends on — every `ctx.<property>`
read is declared in `inject`, every Remote method is in the table, mounted by
the client and implemented by the host, the two dictionaries have the same
keys, no theme token is invented, and the package identity is consistent
across the module id, the descriptor package, the Typert package and the
patch row.

The `ctx` check exists because of a real defect: the client read `ctx.remote`
without declaring `remote` in its inject list, so the bundle failed at
`apply()` with `cannot get property "remote" without inject` — while every
other check was green. Nothing short of walking the source catches that.

## Remote surface

One namespace, `workspaceArchive`, mounted in a single contribution:

| Method | Parameters | Result |
|---|---|---|
| `getThreshold` | — | `{ hours }` |
| `setThreshold` | `hours` | the new threshold |

Every write is range-checked (1–8760 hours) and goes through DSH's config editor; a rejection is reported rather than silently claimed as saved.

## Notes

- No schemastery `Config` schema is declared on purpose: a bundle installed from a local directory does not resolve `@deepseek-ai/schemastery`, so an activation-time schema import fails. The default is declared in `cordis.patch.yml` and validated in `index.js` instead.
- Because no field is declared `.volatile()`, saving a threshold restarts this plugin so `apply` rebuilds its state. The browser only ever sees a rejected request or a fresh threshold.

## License

MIT.