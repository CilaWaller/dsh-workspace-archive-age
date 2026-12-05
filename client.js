/**
 * Client half of dsh-workspace-archive-age.
 *
 * Registers one section into the Settings panel (`settings.section`, id
 * `workspace-archive`, plus a matching `settings.section.icon`). The section,
 * 「工作区归档」, sets an idle-age archive policy PER WORKSPACE — a shared
 * default plus an optional override for each workspace — then archives or
 * restores that workspace's conversations in one click:
 *
 *  - 一键归档: archive every member session that is NOT archived, NOT
 *    running, NOT a blank placeholder or subagent, and whose last activity is
 *    older than the workspace's effective threshold, by calling the built-in
 *    Workspace Controller archiveSession verb once per session. The Host
 *    still refuses any session it considers active, so a running session can
 *    never be archived.
 *  - 一键恢复: unarchive every archived member session of the workspace.
 *
 * The policy is read/written through the plugin's own Remote namespace
 * (`workspaceArchive`), mounted in ONE contribution: two `$mount` calls under
 * one package name fail and would take the whole chain down. The section
 * registers before the mount and never depends on its success, so a Host
 * failure shows as an in-panel message instead of a missing page.
 *
 * All visible text routes through the client locale service under the
 * `workspace-archive` namespace; styles are component-local inline styles so
 * unmounting removes them.
 */
window.__ModuleLoader__.load({
  id: 'dsh-workspace-archive-age',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'workspace-archive';
    const HOURS_PER_DAY = 24;
    const DEFAULT_HOURS = 24;
    const MIN_HOURS = 1;
    const MAX_HOURS = 8760;

    const DICT_ZH = {
      'section.nav': '工作区归档',
      'section.title': '工作区一键归档',
      'section.description': '为每个工作区分别设定「闲置多久才可一键归档」的阈值，再一键归档或恢复该工作区的对话。',
      'default.label': '默认阈值',
      'default.hint': '没有单独设定阈值的工作区使用这个值。',
      'default.save': '保存默认',
      'workspace.label': '「{name}」的阈值',
      'workspace.follow': '跟随默认（{hours} 小时）',
      'workspace.own': '已单独设定',
      'workspace.save': '保存此工作区',
      'workspace.reset': '恢复使用默认',
      'policy.saved': '已保存',
      'panel.workspace': '工作区',
      'panel.summary': '共 {total} 个会话 · {candidates} 个可归档 · {archived} 个已归档',
      'candidates.title': '可归档（超过 {age} · 未运行）',
      'archived.title': '已归档（可恢复）',
      'action.archive': '一键归档',
      'action.restore': '一键恢复',
      'state.busyArchive': '正在归档…',
      'state.busyRestore': '正在恢复…',
      'result.archived': '已归档 {n} 个会话',
      'result.restored': '已恢复 {n} 个会话',
      'result.partial': '（共 {total} 个）',
      'result.failed': '{n} 个失败',
      'progress.label': '{done} / {total}',
      'result.refused': '运行中被拒绝',
      'empty.noCandidates': '没有满足条件的会话',
      'empty.noArchived': '没有已归档会话',
      'empty.noWorkspace': '暂无工作区',
      'age.days': '{n} 天',
      'age.hours': '{n} 小时',
      'unit.day': '天',
      'unit.hour': '小时',
      'save': '保存',
      'host.unavailable': '宿主配置服务未挂载，阈值暂时无法修改',
    };

    const DICT_EN = {
      'section.nav': 'Workspace archive',
      'section.title': 'One-click workspace archive',
      'section.description': 'Set an idle-age threshold per workspace — a shared default plus an optional override for each one — then archive or restore that workspace\'s conversations in one click.',
      'default.label': 'Default threshold',
      'default.hint': 'Used by every workspace without a threshold of its own.',
      'default.save': 'Save default',
      'workspace.label': 'Threshold for "{name}"',
      'workspace.follow': 'Following the default ({hours} hours)',
      'workspace.own': 'Has its own threshold',
      'workspace.save': 'Save this workspace',
      'workspace.reset': 'Use the default again',
      'policy.saved': 'Saved',
      'panel.workspace': 'Workspace',
      'panel.summary': '{total} conversations · {candidates} archivable · {archived} archived',
      'candidates.title': 'Archivable (past {age} · not running)',
      'archived.title': 'Archived (restorable)',
      'action.archive': 'Archive now',
      'action.restore': 'Restore all',
      'state.busyArchive': 'Archiving…',
      'state.busyRestore': 'Restoring…',
      'result.archived': 'Archived {n} sessions',
      'result.restored': 'Restored {n} sessions',
      'result.partial': '(of {total})',
      'result.failed': '{n} failed',
      'progress.label': '{done} / {total}',
      'result.refused': 'refused: still running',
      'empty.noCandidates': 'No sessions meet the conditions',
      'empty.noArchived': 'No archived sessions',
      'empty.noWorkspace': 'No workspaces yet',
      'age.days': '{n} days',
      'age.hours': '{n} hours',
      'unit.day': 'days',
      'unit.hour': 'hours',
      'save': 'Save',
      'host.unavailable': 'Host config service is not mounted; the threshold cannot be changed yet',
    };

    /** Translate with an inline fallback so an unknown host locale never renders raw keys. */
    function makeT(locale) {
      let translate = null;
      try { translate = locale.bind(NS); } catch (error) { translate = null; }
      return (key, params, fallback) => {
        let out;
        try { out = translate ? translate(key, params) : undefined; } catch (error) { out = undefined; }
        if (typeof out !== 'string' || out.length === 0 || out === key) {
          let text = fallback ?? key;
          if (params && typeof text === 'string') {
            for (const [name, value] of Object.entries(params)) {
              text = text.split('{' + name + '}').join(String(value));
            }
          }
          return text;
        }
        return out;
      };
    }

    /** Archive-box glyph shared by the settings nav icon and the section header. */
    function ArchiveGlyph({ size = 16 }) {
      return h('svg', {
        viewBox: '0 0 36 36', width: size, height: size, 'aria-hidden': true,
        style: { display: 'block', flexShrink: 0 },
      },
        h('path', {
          d: 'M6 8h24a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Zm3 9h18v9a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3Zm7.5 3h3v3h2.5L18 27.5 14 23h2.5Z',
          fill: 'currentColor',
          fillRule: 'evenodd',
        }));
    }

    /** Render a threshold in the coarsest whole unit that stays exact. */
    function ageLabel(t, hours) {
      if (hours >= HOURS_PER_DAY && hours % HOURS_PER_DAY === 0) {
        return t('age.days', { n: hours / HOURS_PER_DAY }, (hours / HOURS_PER_DAY) + ' 天');
      }
      return t('age.hours', { n: hours }, hours + ' 小时');
    }

    function relativeAge(t, updatedAt, now) {
      const days = Math.floor((now - updatedAt) / (HOURS_PER_DAY * 60 * 60 * 1000));
      if (days >= 1) return t('age.days', { n: days }, days + ' 天前');
      const hours = Math.max(1, Math.floor((now - updatedAt) / (60 * 60 * 1000)));
      return t('age.hours', { n: hours }, hours + ' 小时前');
    }

    /** Descriptor of one Remote invocation, mirroring the host Typert manifest. */
    function desc(method, params) {
      return {
        id: 'dsh-workspace-archive-age#workspaceArchive/' + method,
        service: 'workspaceArchiveSettings',
        namespace: 'workspaceArchive',
        method,
        invocation: { kind: 'direct' },
        parameters: (params ?? []).map((p) => ({
          name: p.name,
          wire: p.name,
          source: 'json',
          codec: {
            mode: 'strict',
            typeSymbol: 'dsh-workspace-archive-age/types#' + p.name,
            create: () => ({ parse: (v) => v }),
          },
        })),
        result: {
          mode: 'strict',
          typeSymbol: 'dsh-workspace-archive-age/types#' + method + '.result',
          create: () => ({ parse: (value) => value }),
        },
      };
    }

    /**
     * All three methods travel in ONE contribution.
     *
     * `$mount` registers the contribution with the client Typert registry,
     * which rejects a second contribution from the same `package` in the same
     * batch, so a single call is both legal and atomic. The failure is caught
     * here: the settings section must survive a Host-side mount failure and
     * report it in place instead of disappearing.
     */
    const MOUNT_CONTRIBUTION = {
      package: 'dsh-workspace-archive-age',
      descriptors: [
        desc('getPolicy'),
        desc('setDefault', [{ name: 'hours' }]),
        desc('setWorkspace', [{ name: 'workspaceId' }, { name: 'hours' }]),
      ],
    };

    /** Set by apply(); the whole module shares this closure, so no window global. */
    let hostCtx = null;

    const policyApi = () => {
      const api = hostCtx === null ? undefined : hostCtx.get('remote.workspaceArchive');
      if (!api || typeof api.getPolicy !== 'function' || typeof api.setDefault !== 'function'
        || typeof api.setWorkspace !== 'function') {
        return undefined;
      }
      return api;
    };

    const unwrap = (result, what) => {
      if (result && result.ok === true) return result.value;
      if (result && result.error) {
        throw new Error(what + ': ' + (result.error.message ?? String(result.error)));
      }
      return result;
    };

    function useLocaleTick(locale) {
      const [, setTick] = React.useState(0);
      React.useEffect(() => locale.subscribe(() => setTick(tick => tick + 1)), [locale]);
    }

    /** Subscribe an observable snapshot source into React state. */
    function useSource(source) {
      const [, setTick] = React.useState(0);
      React.useEffect(() => (
        source.subscribe(() => setTick(tick => tick + 1))
      ), [source]);
      return source.getSnapshot();
    }

    /**
     * A low-frequency clock so a threshold that is measured in hours does
     * not freeze at the moment the panel was opened: without it, a Session
     * that crosses the line while the panel sits idle stays out of the list
     * until something else re-renders it.
     *
     * One minute is the finest grain the UI can show, so a tick per minute is
     * both enough and cheap — the panel is a settings page, not a live view.
     */
    function useMinuteTick() {
      const [tick, setTick] = React.useState(0);
      React.useEffect(() => {
        const timer = setInterval(() => setTick(value => value + 1), 60_000);
        return () => clearInterval(timer);
      }, []);
      return tick;
    }

    /** Normalise a policy snapshot from the Host. */
    const normalizePolicy = (value) => ({
      defaultHours: Number.isFinite(Number(value?.defaultHours)) && Number(value.defaultHours) >= 1
        ? Math.floor(Number(value.defaultHours))
        : DEFAULT_HOURS,
      byWorkspace: (value && typeof value.byWorkspace === 'object' && value.byWorkspace !== null)
        ? value.byWorkspace
        : {},
    });

    /** Read the policy, re-reading whenever `reloadKey` changes. */
    function usePolicy(reloadKey) {
      const [state, setState] = React.useState({ policy: { defaultHours: DEFAULT_HOURS, byWorkspace: {} }, error: null });
      React.useEffect(() => {
        const api = policyApi();
        if (api === undefined) {
          setState({ policy: { defaultHours: DEFAULT_HOURS, byWorkspace: {} }, error: 'unmounted' });
          return;
        }
        let live = true;
        api.getPolicy()
          .then((result) => {
            if (!live) return;
            setState({ policy: normalizePolicy(unwrap(result, 'getPolicy')), error: null });
          })
          .catch((error) => {
            if (!live) return;
            setState({ policy: { defaultHours: DEFAULT_HOURS, byWorkspace: {} }, error: String(error?.message ?? error) });
          });
        return () => { live = false; };
      }, [reloadKey]);
      return state;
    }

    /** Number + unit editor with a Save button, shared by default and per-workspace rows. */
    function ThresholdEditor({ t, label, hint, hours, saveLabel, onSave, onReset, resetLabel }) {
      const [mode, setMode] = React.useState('preset');
      const [amount, setAmount] = React.useState('1');
      const [unit, setUnit] = React.useState('day');
      const [busy, setBusy] = React.useState(false);
      const [note, setNote] = React.useState(null);

      React.useEffect(() => {
        const days = hours / HOURS_PER_DAY;
        if (Number.isInteger(days) && days >= 1) {
          setUnit('day');
          setAmount(String(days));
        } else {
          setUnit('hour');
          setAmount(String(hours));
        }
        setNote(null);
      }, [hours]);

      const toHours = () => {
        const value = Number(amount);
        if (!Number.isFinite(value) || value <= 0) return null;
        const next = unit === 'day' ? Math.round(value * HOURS_PER_DAY) : Math.round(value);
        return Math.min(MAX_HOURS, Math.max(MIN_HOURS, next));
      };

      const save = () => {
        const api = policyApi();
        const next = toHours();
        if (api === undefined) {
          setNote({ kind: 'error', text: t('host.unavailable', null, '宿主配置服务未挂载，阈值暂时无法修改') });
          return;
        }
        if (next === null) {
          setNote({ kind: 'error', text: String(amount) });
          return;
        }
        setBusy(true);
        onSave(next)
          .then(() => {
            setBusy(false);
            setNote({ kind: 'ok', text: t('policy.saved', null, '已保存') });
          })
          .catch((error) => {
            setBusy(false);
            setNote({ kind: 'error', text: String(error?.message ?? error) });
          });
      };

      const inputStyle = {
        borderRadius: 8, padding: '6px 8px', fontSize: 13, background: 'transparent',
        color: 'inherit', border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.35))',
      };
      const buttonStyle = {
        padding: '6px 14px', borderRadius: 8, fontSize: 13, cursor: busy ? 'default' : 'pointer',
        border: '1px solid var(--dsw-alias-brand-primary, #4f7cff)',
        background: 'var(--dsw-alias-brand-primary, #4f7cff)',
        color: 'var(--dsw-alias-label-on-color, #fff)', opacity: busy ? 0.45 : 1,
      };

      return h('div', { style: { marginBottom: 18 } },
        h('div', { style: { fontWeight: 600, marginBottom: 4, fontSize: 13 } }, label),
        hint !== undefined && hint !== null && h('div', { style: { color: 'var(--dsw-alias-label-secondary, inherit)', fontSize: 12, marginBottom: 8 } }, hint),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } },
          h('input', {
            type: 'number', min: 1, max: MAX_HOURS, value: amount, 'aria-label': label,
            onChange: (event) => setAmount(event.target.value), disabled: busy, style: { ...inputStyle, width: 90 },
          }),
          h('select', {
            value: unit, onChange: (event) => setUnit(event.target.value), disabled: busy,
            style: { ...inputStyle },
          },
            h('option', { value: 'day' }, t('unit.day', null, '天')),
            h('option', { value: 'hour' }, t('unit.hour', null, '小时'))),
          h('button', { type: 'button', disabled: busy, onClick: () => save(), style: buttonStyle }, saveLabel),
          onReset !== undefined && onReset !== null && h('button', {
            type: 'button', disabled: busy, onClick: () => {
              setBusy(true);
              onReset()
                .then(() => {
                  setBusy(false);
                  setNote({ kind: 'ok', text: t('policy.saved', null, '已保存') });
                })
                .catch((error) => {
                  setBusy(false);
                  setNote({ kind: 'error', text: String(error?.message ?? error) });
                });
            },
            style: {
              padding: '6px 14px', borderRadius: 8, fontSize: 13, cursor: busy ? 'default' : 'pointer',
              border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.35))',
              background: 'transparent', color: 'inherit', opacity: busy ? 0.45 : 1,
            },
          }, resetLabel)),
        note !== null && h('div', {
          role: 'status',
          style: {
            marginTop: 8, fontSize: 12,
            color: note.kind === 'error'
              ? 'var(--dsw-alias-state-error-primary, #d64545)'
              : 'var(--dsw-alias-state-success-primary, #2e9e5b)',
          },
        }, note.text));
    }

    /**
     * The archive/unarchive face to use.
     *
     * `ctx.uiWorkspace.archiveSession` is `ctx.workspaces.archiveSession` plus
     * one behaviour that matters here: when the archived Session is the one
     * the user is looking at, the main view is cleared. Archiving through the
     * lower-level face instead leaves the view on a conversation that is now
     * archived and unopenable — the state DSH's own `archivedNotOpenable`
     * notice exists for. A bulk archive is exactly where this shows up.
     *
     * `ctx.get` rather than `ctx.uiWorkspace`: the UI face is a committed
     * service, but reading it through `get` keeps this plugin from waiting on
     * a service it does not strictly need, and the fallback keeps it working
     * in a composition that ships the workspace controller without the UI.
     */
    function archiveFace() {
      const ui = ctx.get('uiWorkspace');
      return ui !== undefined && typeof ui.archiveSession === 'function' ? ui : ctx.workspaces;
    }

    function WorkspaceArchiveSection() {
      useLocaleTick(locale);
      const wsSnapshot = useSource(ctx.workspaces.list);
      const sessionList = useSource(ctx.sessions.list);
      const t = makeT(locale);

      const [selectedId, setSelectedId] = React.useState(undefined);
      const [busy, setBusy] = React.useState(null);
      const [result, setResult] = React.useState(null);
      const [reloadKey, setReloadKey] = React.useState(0);
      const [progress, setProgress] = React.useState(null);
      // A batch can outlive the panel (the user closes Settings mid-run), and
      // setting state after unmount is a warning React will keep printing.
      const alive = React.useRef(true);
      React.useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; };
      }, []);

      const { policy, error: policyError } = usePolicy(reloadKey);
      // Recomputed every minute so the idle-age boundary and the per-row
      // ages stay true while the panel is open.
      const minuteTick = useMinuteTick();

      const workspaces = wsSnapshot.items;
      const ready = wsSnapshot.phase === 'ready' && sessionList.phase === 'ready';
      const summaries = sessionList.byId;
      const archivedSet = React.useMemo(() => new Set(wsSnapshot.archivedSessionIds), [wsSnapshot.archivedSessionIds]);

      const selected = React.useMemo(() => (
        workspaces.find(item => item.workspaceId === selectedId)
        ?? (workspaces.length > 0 ? workspaces[0] : undefined)
      ), [workspaces, selectedId]);

      // Effective threshold of the selected workspace: its own override when
      // present, otherwise the shared default. Declared before every consumer
      // so no callback can reach it in its temporal dead zone.
      const overrideHours = selected === undefined ? 0 : Number(policy.byWorkspace[selected.workspaceId]);
      const hasOverride = Number.isFinite(overrideHours) && overrideHours >= 1;
      const effectiveHours = hasOverride ? Math.floor(overrideHours) : policy.defaultHours;

      const derived = React.useMemo(() => {
        const candidates = [];
        const restorable = [];
        if (selected === undefined) return { candidates, restorable, total: 0, now: Date.now() };
        const now = Date.now();
        const cutoff = now - effectiveHours * 60 * 60 * 1000;
        // Every member the workspace accounts for, whether or not it can be
        // archived: the summary reports the whole group so the two lists
        // below are visibly a partition of it.
        let total = 0;
        for (const id of selected.sessionIds) {
          const row = summaries[id];
          if (row === undefined) continue;
          total += 1;
          if (archivedSet.has(id)) {
            restorable.push(row);
            continue;
          }
          // Archive admission mirrors the Host rule and adds the age gate:
          // the Host refuses active sessions on its own, we simply do not
          // offer them.
          if (row.running) continue;
          if (row.blank) continue;
          if (row.origin === 'subagent' || row.parentId !== undefined) continue;
          if (row.updatedAt > cutoff) continue;
          candidates.push(row);
        }
        return { candidates, restorable, total, now };
      }, [selected, summaries, archivedSet, effectiveHours, minuteTick]);

      async function runArchive() {
        if (busy !== null) return;
        setBusy('archive');
        setResult(null);
        let archived = 0;
        const failures = [];
        const face = archiveFace();
        for (const row of derived.candidates) {
          try {
            await face.archiveSession(row.id);
            archived += 1;
            // Progress after every row: a batch over a large workspace takes
            // long enough that a frozen counter reads as a hung app.
            if (alive.current) setProgress({ done: archived, total: derived.candidates.length });
          } catch (error) {
            const code = error && error.rpcError ? error.rpcError.code : undefined;
            failures.push({
              title: row.displayTitle,
              message: code === 'workspace/session-active'
                ? t('result.refused', null, '运行中被拒绝')
                : String((error && error.message) || error).slice(0, 120),
            });
          }
        }
        if (!alive.current) return;
        setBusy(null);
        setProgress(null);
        setResult({ kind: 'archive', ok: archived, total: derived.candidates.length, failures });
      }

      async function runRestore() {
        if (busy !== null) return;
        setBusy('restore');
        setResult(null);
        let restored = 0;
        const failures = [];
        const face = archiveFace();
        for (const row of derived.restorable) {
          try {
            await face.unarchiveSession(row.id);
            restored += 1;
            if (alive.current) setProgress({ done: restored, total: derived.restorable.length });
          } catch (error) {
            failures.push({
              title: row.displayTitle,
              message: String((error && error.message) || error).slice(0, 120),
            });
          }
        }
        if (!alive.current) return;
        setBusy(null);
        setProgress(null);
        setResult({ kind: 'restore', ok: restored, total: derived.restorable.length, failures });
      }

      const palette = {
        text: 'var(--dsw-alias-label-primary, inherit)',
        subtext: 'var(--dsw-alias-label-secondary, inherit)',
        border: 'var(--dsw-alias-border-l1, rgba(127,127,127,0.35))',
        accent: 'var(--dsw-alias-brand-primary, #4f7cff)',
        onAccent: 'var(--dsw-alias-label-on-color, #fff)',
        danger: 'var(--dsw-alias-state-error-primary, #d64545)',
        success: 'var(--dsw-alias-state-success-primary, #2e9e5b)',
      };

      const buttonStyle = (enabled, primary) => ({
        padding: '7px 14px', borderRadius: 8, cursor: enabled ? 'pointer' : 'default',
        border: '1px solid ' + (primary && enabled ? palette.accent : palette.border),
        background: primary && enabled ? palette.accent : 'transparent',
        color: primary && enabled ? palette.onAccent : palette.text,
        fontSize: 13, textAlign: 'center', opacity: enabled ? 1 : 0.45,
      });

      const rowStyle = {
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 8, padding: '4px 0', color: palette.subtext, fontSize: 12,
      };

      const sectionTitle = { fontWeight: 600, color: palette.text, marginBottom: 4, fontSize: 13 };

      if (!ready) {
        return h('div', { style: { color: palette.subtext } }, '…');
      }

      if (workspaces.length === 0) {
        return h('div', { style: { color: palette.subtext } }, t('empty.noWorkspace', null, '暂无工作区'));
      }

      const optionLabel = (item) => item.title === item.path ? item.title : item.title + ' · ' + item.path;

      const children = [];
      children.push(h('h2', {
        key: 'title',
        style: { display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 6px', fontSize: 15, fontWeight: 600, color: palette.text },
      },
        h(ArchiveGlyph, { size: 18 }),
        t('section.title', null, '工作区一键归档')));
      children.push(h('p', { key: 'desc', style: { margin: '0 0 20px', color: palette.subtext, fontSize: 12 } },
        t('section.description', null, '')));

      // Default threshold row
      children.push(h(ThresholdEditor, {
        key: 'default-policy',
        t,
        label: t('default.label', null, '默认阈值') + ' · ' + ageLabel(t, policy.defaultHours),
        hint: t('default.hint', null, ''),
        hours: policy.defaultHours,
        saveLabel: t('default.save', null, '保存默认'),
        onSave: (hours) => {
          const api = policyApi();
          if (api === undefined) return Promise.reject(new Error(t('host.unavailable', null, '宿主配置服务未挂载')));
          return Promise.resolve(api.setDefault({ hours })).then((r) => unwrap(r, 'setDefault')).then(() => setReloadKey(k => k + 1));
        },
      }));

      // Selected workspace's own threshold row
      children.push(h(ThresholdEditor, {
        key: 'workspace-policy',
        t,
        label: t('workspace.label', { name: selected.title }, '阈值') + ' · '
          + (hasOverride
            ? t('workspace.own', null, '已单独设定') + ' ' + ageLabel(t, effectiveHours)
            : t('workspace.follow', { hours: policy.defaultHours }, '跟随默认')),
        hours: hasOverride ? effectiveHours : policy.defaultHours,
        saveLabel: t('workspace.save', null, '保存此工作区'),
        onSave: (hours) => {
          const api = policyApi();
          if (api === undefined) return Promise.reject(new Error(t('host.unavailable', null, '宿主配置服务未挂载')));
          return Promise.resolve(api.setWorkspace({ workspaceId: selected.workspaceId, hours }))
            .then((r) => unwrap(r, 'setWorkspace')).then(() => setReloadKey(k => k + 1));
        },
        onReset: hasOverride ? () => {
          const api = policyApi();
          if (api === undefined) return Promise.reject(new Error(t('host.unavailable', null, '宿主配置服务未挂载')));
          return Promise.resolve(api.setWorkspace({ workspaceId: selected.workspaceId, hours: 0 }))
            .then((r) => unwrap(r, 'setWorkspace')).then(() => setReloadKey(k => k + 1));
        } : null,
        resetLabel: t('workspace.reset', null, '恢复使用默认'),
      }));

      // Workspace picker
      children.push(h('label', { key: 'ws', style: { display: 'block', marginBottom: 16, maxWidth: 420 } },
        h('span', { style: { display: 'block', color: palette.subtext, marginBottom: 4, fontSize: 12 } }, t('panel.workspace', null, '工作区')),
        h('select', {
          value: selected.workspaceId,
          onChange: (event) => { setSelectedId(event.target.value); setResult(null); },
          style: { width: '100%', boxSizing: 'border-box', borderRadius: 8, padding: '6px 8px', fontSize: 13, background: 'transparent', color: palette.text, border: '1px solid ' + palette.border },
        }, workspaces.map(item => h('option', { key: item.workspaceId, value: item.workspaceId }, optionLabel(item))))));

      // One line telling the whole group's shape before either list is read.
      children.push(h('div', {
        key: 'summary',
        style: { marginTop: -6, marginBottom: 14, color: palette.subtext, fontSize: 12 },
      }, t('panel.summary', {
        total: derived.total,
        candidates: derived.candidates.length,
        archived: derived.restorable.length,
      }, '')));

      // Candidates
      children.push(h('div', { key: 'cand', style: { marginBottom: 16 } },
        h('div', { style: sectionTitle },
          t('candidates.title', { age: ageLabel(t, effectiveHours) }, '可归档') + ' · ' + derived.candidates.length),
        h('div', { style: { border: '1px solid ' + palette.border, borderRadius: 8, padding: '4px 10px', maxHeight: 180, overflowY: 'auto' } },
          derived.candidates.length === 0
            ? h('div', { style: rowStyle }, t('empty.noCandidates', null, '没有满足条件的会话'))
            : derived.candidates.map(row => h('div', { key: row.id, style: rowStyle, title: row.id },
              h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, row.displayTitle),
              h('span', { style: { flexShrink: 0 } }, relativeAge(t, row.updatedAt, derived.now)))))));

      // Archived members
      children.push(h('div', { key: 'arch', style: { marginBottom: 16 } },
        h('div', { style: sectionTitle }, t('archived.title', null, '已归档（可恢复）') + ' · ' + derived.restorable.length),
        h('div', { style: { border: '1px solid ' + palette.border, borderRadius: 8, padding: '4px 10px', maxHeight: 180, overflowY: 'auto' } },
          derived.restorable.length === 0
            ? h('div', { style: rowStyle }, t('empty.noArchived', null, '没有已归档会话'))
            : derived.restorable.map(row => h('div', { key: row.id, style: rowStyle, title: row.id },
              h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, row.displayTitle))))));

      // Actions
      children.push(h('div', { key: 'actions', style: { display: 'flex', gap: 10 } },
        h('button', {
          type: 'button', style: buttonStyle(busy === null && derived.candidates.length > 0, true),
          disabled: busy !== null || derived.candidates.length === 0,
          onClick: () => { void runArchive(); },
        }, busy === 'archive'
            ? (progress !== null
              ? t('progress.label', { done: progress.done, total: progress.total }, progress.done + ' / ' + progress.total)
              : t('state.busyArchive', null, '正在归档…'))
            : t('action.archive', null, '一键归档')),
        h('button', {
          type: 'button', style: buttonStyle(busy === null && derived.restorable.length > 0, false),
          disabled: busy !== null || derived.restorable.length === 0,
          onClick: () => { void runRestore(); },
        }, busy === 'restore'
            ? (progress !== null
              ? t('progress.label', { done: progress.done, total: progress.total }, progress.done + ' / ' + progress.total)
              : t('state.busyRestore', null, '正在恢复…'))
            : t('action.restore', null, '一键恢复'))));

      // Result
      if (result !== null) {
        const tone = result.failures.length > 0 ? palette.danger : palette.success;
        const lines = [];
        const ofTotal = result.total !== undefined && result.total !== result.ok
          ? ' ' + t('result.partial', { total: result.total }, '（共 ' + result.total + ' 个）')
          : '';
        if (result.kind === 'archive' && result.ok > 0) {
          lines.push(t('result.archived', { n: result.ok }, '已归档 ' + result.ok + ' 个会话') + ofTotal);
        }
        if (result.kind === 'restore' && result.ok > 0) {
          lines.push(t('result.restored', { n: result.ok }, '已恢复 ' + result.ok + ' 个会话') + ofTotal);
        }
        if (result.failures.length > 0) lines.push(t('result.failed', { n: result.failures.length }, result.failures.length + ' 个失败'));
        children.push(h('div', {
          key: 'result', role: 'status',
          style: { marginTop: 16, paddingTop: 12, borderTop: '1px solid ' + palette.border, color: tone, fontSize: 13 },
        },
          lines.map((line, index) => h('div', { key: index }, line)),
          result.failures.map((failure, index) => h('div', { key: 'f' + index, style: { color: palette.subtext, fontSize: 12 } },
            failure.title + ' — ' + failure.message))));
      }

      if (policyError !== null && policyError !== 'unmounted') {
        children.push(h('div', {
          key: 'policy-error', role: 'status',
          style: { marginTop: 12, fontSize: 12, color: palette.danger },
        }, policyError));
      }

      return h('div', { style: { maxWidth: 640, width: '100%', boxSizing: 'border-box', padding: '4px 0 24px', color: palette.text, fontSize: 13, lineHeight: 1.5 } }, children);
    }

    function SectionNavIcon(props) {
      return h(ArchiveGlyph, { size: props.size });
    }

    // `locale` is the shared module-scope handle apply() installs; components
    // read it through this slot, so no prop chain is needed.
    let locale = null;
    const t = makeT({
      bind: () => {
        if (locale === null) {
          // Before apply(): a caller that renders too early gets a loud
          // failure instead of silent raw keys.
          return () => { throw new Error('locale service is not available yet'); };
        }
        return locale.bind(NS);
      },
    });

    return {
      // 'remote' must be declared to reach ctx.remote at all — Cordis refuses
      // the property without it ("cannot get property 'remote' without
      // inject"), which is also what $mount and ctx.get('remote.<ns>') need.
      inject: ['remote', 'slots', 'workspaces', 'sessions', 'locale'],
      apply(ctx) {
        hostCtx = ctx;
        locale = ctx.locale;
        const tApply = makeT(locale);

        // Register the section dictionaries before any component renders.
        ctx.effect(() => {
          const disposers = [];
          for (const [id, dict] of [['zh', DICT_ZH], ['en', DICT_EN]]) {
            try { disposers.push(locale.register(NS, id, dict)); } catch (error) { /* keep the rest */ }
          }
          return () => { for (const dispose of disposers) { try { dispose(); } catch (error) { /* already gone */ } } };
        }, 'workspace-archive.locale');

        // One atomic mount for all three methods; a failure must not take the
        // section down with it, so the rejection is caught and reported.
        Promise.resolve(ctx.remote.$mount(MOUNT_CONTRIBUTION))
          .catch((error) => {
            ctx.logger.warn(`workspace-archive: Remote 挂载失败 ${error?.message ?? error}`);
          });

        // The settings section registers BEFORE the mount request and never
        // depends on its outcome.
        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'workspace-archive-age',
          order: 90,
          label: () => tApply('section.nav', null, '工作区归档'),
          locale: NS,
        }, WorkspaceArchiveSection)), 'workspace-archive.section');

        ctx.effect(() => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'workspace-archive-age',
          label: 'workspace archive',
        }, SectionNavIcon)), 'workspace-archive.section.icon');
      },
    };
  },
});