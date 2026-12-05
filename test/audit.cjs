// Source-contract checks for dsh-workspace-archive-age.
//
//   node test/audit.cjs
//
// These are not unit tests: they assert that the source still says what the
// plugin's behaviour depends on. Every check here exists because its absence
// broke something once.
//
// The `ctx` audit is here because of a real defect: the client read
// `ctx.remote` without declaring `remote` in its inject list, so the bundle
// failed at apply() with "cannot get property 'remote' without inject" —
// while every syntax and contract check was green. Nothing short of walking
// the source catches that.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(DIR, rel), 'utf8');

let failed = false;
const ok = (msg) => console.log('  ok   ' + msg);
const bad = (msg) => { failed = true; console.log('  FAIL ' + msg); };

// Comments can mention `ctx.remote` in prose; that is not a property read.
const stripComments = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');

console.log('== syntax ==');
for (const file of ['client.js', 'index.js', 'methods.js', 'typert.host.js']) {
  try {
    // A module parse is what the loader does; the script parse is a fallback
    // for environments without --experimental-vm-modules.
    if (vm.SourceTextModule) new vm.SourceTextModule(read(file), { identifier: file });
    else new vm.Script(read(file), { filename: file });
    ok(file);
  } catch (error) {
    bad(file + ': ' + error.message);
  }
}

console.log('== context properties vs inject ==');
const BUILTIN = new Set([
  'ctx', 'effect', 'effects', 'logger', 'plugin', 'plugins', 'inject', 'provide',
  'reflect', 'events', 'parallel', 'waterfall', 'fiber', 'setTimeout', 'setInterval',
  'clearTimeout', 'clearInterval', 'get', 'ready', 'on', 'off', 'state', 'config',
  'entry', 'root', 'parent', 'scope', 'app', 'emitter',
]);
const propsOf = (raw) => {
  const out = new Set();
  for (const m of stripComments(raw).matchAll(/\b(?:ctx|hostCtx)\.([A-Za-z_$][\w$]*)/g)) out.add(m[1]);
  return out;
};
const injectOf = (raw) => {
  const m = /inject:\s*\[([^\]]*)\]/.exec(stripComments(raw));
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
};

for (const [label, file] of [['client', 'client.js'], ['host', 'index.js']]) {
  const src = read(file);
  const declared = injectOf(src);
  const reached = new Set();
  for (const m of stripComments(src).matchAll(/\bctx\.get\('([^']+)'\)/g)) reached.add(m[1]);
  for (const prop of propsOf(src)) {
    if (BUILTIN.has(prop) || declared.includes(prop) || reached.has(prop)) continue;
    bad(label + ' reads ctx.' + prop + ' without declaring it in inject');
  }
  ok(label + ': ' + (declared.length ? declared.join(', ') : 'no service inject needed'));
}

// A bare `ctx` only exists inside apply's parameter scope. A factory-level
// helper or component that reads `ctx.workspaces` compiles fine and passes
// every inject check, then throws `ReferenceError: ctx is not defined` at
// render time — which is how the settings section once went blank while its
// nav row kept working. Everything outside apply must go through the
// module-level handle (hostCtx in the client) instead.
console.log('== bare ctx outside apply ==');
{
  const src = read('client.js');
  const stripped = stripComments(src);
  const at = stripped.indexOf('apply(ctx)');
  if (at < 0) bad('client.js has no apply(ctx) entry point');
  else {
    // Brace-match apply's body so the check covers the whole function.
    const open = stripped.indexOf('{', at);
    let depth = 0;
    let end = -1;
    for (let i = open; i < stripped.length; i++) {
      if (stripped[i] === '{') depth++;
      else if (stripped[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end < 0) bad('could not find the end of apply(ctx)');
    else {
      const outside = stripped.slice(0, at) + stripped.slice(end + 1);
      const lines = outside.split('\n');
      const hits = [];
      outside.split('\n').forEach((l, i) => { if (/\bctx\./.test(l)) hits.push((i + 1) + ': ' + l.trim().slice(0, 90)); });
      if (hits.length) bad('bare ctx outside apply (use the hostCtx handle):\n         ' + hits.join('\n         '));
      else ok('no bare ctx outside apply(ctx)');
    }
  }
}

console.log('== remote surface ==');
const methodsSrc = read('methods.js');
const clientSrc = read('client.js');
const hostSrc = read('index.js');
const table = [...methodsSrc.matchAll(/method: '(\w+)'/g)].map((m) => m[1]);
const declared = [...clientSrc.matchAll(/desc\('(\w+)'/g)].map((m) => m[1]);
for (const name of new Set([...table, ...declared])) {
  if (!table.includes(name)) bad(name + ' mounted by the client but absent from methods.js');
  else if (!declared.includes(name)) bad(name + ' in methods.js but never mounted by the client');
  else if (!new RegExp('\\b' + name + '\\s*\\(').test(hostSrc)) bad(name + ' declared but not implemented by the host service');
  else ok('method ' + name + ': declared, mounted, implemented');
}
if (!/ctx\.remote\.\$mount/.test(stripComments(clientSrc))) bad('the client never calls ctx.remote.$mount');
else ok('client mounts its contribution');
if (!/provide\(SERVICE_KEY, service\)/.test(hostSrc)) bad('the host never provides the service');
else ok('host provides the service');
if (!/serviceKey: SERVICE_KEY/.test(hostSrc)) bad('the host does not declare the typertRemote binding');
else ok('host declares the typertRemote binding');

console.log('== remote call convention ==');
// Generated client Remote APIs are POSITIONAL: call arguments map to
// descriptor parameters by index (`setThreshold(24)`), and a wrapper object
// (`setThreshold({hours: 24})`) travels as the wire value itself — the host
// codec then rejects it with `wire field "..." failed boundary validation`.
// Both sides were shipped wrong once; this check pins the convention.
const hostClean = stripComments(hostSrc);
const clientClean = stripComments(clientSrc);

/** Text of the top-level arguments at the call site whose `(` is at `open`. */
function argumentList(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') { depth--; if (depth === 0) {
      const body = src.slice(open + 1, i);
      if (body.trim() === '') return [];
      const parts = [];
      let part = '', d = 0;
      for (const ch of body) {
        if ('([{'.includes(ch)) d++;
        else if (')]}'.includes(ch)) d--;
        if (ch === ',' && d === 0) { parts.push(part.trim()); part = ''; }
        else part += ch;
      }
      parts.push(part.trim());
      return parts;
    } }
  }
  return null;
}

/** Declared parameter count per method, parsed from methods.js. */
const methodsClean = stripComments(methodsSrc);
const paramCount = {};
for (const m of methodsClean.matchAll(/method: '(\w+)', params: \[([^\]]*)\]/g)) {
  paramCount[m[1]] = (m[2].match(/name:/g) ?? []).length;
}

for (const call of clientClean.matchAll(/\bapi\.(\w+)\s*\(/g)) {
  const name = call[1];
  if (!(name in paramCount)) continue; // not a mounted method (e.g. a stub)
  const args = argumentList(clientClean, call.index + call[0].length - 1);
  if (args === null) { bad(name + ': could not parse the call site'); continue; }
  const declared = paramCount[name];
  if (declared === 0) {
    if (args.length !== 0) bad(name + ' takes no parameters but is called with ' + args.length + ' argument(s)');
    else ok(name + ' called with no arguments');
    continue;
  }
  if (/^[{[]/.test(args[0])) {
    bad(name + ' is called with an object/array first argument — Remote calls are POSITIONAL; pass the value itself');
    continue;
  }
  if (args.length !== declared) bad(name + ' called with ' + args.length + ' argument(s) but the descriptor declares ' + declared);
  else ok(name + ' called positionally with ' + declared + ' argument(s)');
}

for (const name of Object.keys(paramCount)) {
  const declared = paramCount[name];
  const at = hostClean.search(new RegExp('\\b' + name + '\\s*\\('));
  if (at < 0) continue; // missing implementation is reported by the surface check
  const params = argumentList(hostClean, hostClean.indexOf('(', at));
  if (params === null) { bad(name + ': could not parse the host signature'); continue; }
  if (params.length !== declared) bad('host ' + name + ' takes ' + params.length + ' parameter(s) but the descriptor declares ' + declared);
  else if (declared > 0 && /^[{[]/.test(params[0])) bad('host ' + name + ' takes a wrapper object — the gateway dispatches POSITIONALLY');
  else ok('host ' + name + ' takes ' + declared + ' positional parameter(s)');
}

console.log('== dictionaries ==');
const dictOf = (name) => {
  const start = clientSrc.indexOf('const ' + name + ' = {');
  const end = clientSrc.indexOf('\n    };', start);
  return [...clientSrc.slice(start, end).matchAll(/^\s*'([^']+)':/gm)].map((m) => m[1]);
};
const zh = dictOf('DICT_ZH');
const en = dictOf('DICT_EN');
const gap = zh.filter((k) => !en.includes(k)).concat(en.filter((k) => !zh.includes(k)));
if (gap.length) bad('zh/en key sets differ: ' + gap.join(', '));
else ok(zh.length + ' keys, zh/en parity');

console.log('== theme tokens ==');
const LEGAL = new Set([
  '--dsw-alias-bg-layer-1', '--dsw-alias-border-l1', '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary', '--dsw-alias-label-on-color', '--dsw-alias-brand-primary',
  '--dsw-alias-state-error-primary', '--dsw-alias-state-success-primary',
]);
const used = [...new Set([...clientSrc.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))];
const unknown = used.filter((token) => !LEGAL.has(token));
if (unknown.length) bad('unknown theme tokens: ' + unknown.join(', '));
else ok(used.length + ' tokens, all real');

console.log('== identity ==');
const pkg = JSON.parse(read('package.json'));
const name = pkg.name;
const ids = [
  ['module id', /window\.__ModuleLoader__\.load\(\{\s*id: '([^']+)'/, clientSrc],
  ['descriptor package', /package: '([^']+)'/, clientSrc],
  ['methods PACKAGE', /export const PACKAGE = '([^']+)'/, methodsSrc],
  ['patch name', /name:\s*'([^']+)'/, read('cordis.patch.yml')],
];
for (const [label, re, hay] of ids) {
  const m = re.exec(hay);
  if (!m || m[1] !== name) bad(label + ' = ' + (m ? m[1] : '?') + ', expected ' + name);
  else ok(label + ' = ' + name);
}
const sectionId = /name: 'settings\.section',\s*id: '([^']+)'/s.exec(clientSrc);
const iconId = /name: 'settings\.section\.icon',\s*id: '([^']+)'/s.exec(clientSrc);
if (!sectionId || !iconId || sectionId[1] !== iconId[1]) bad('section and icon slot ids differ');
else ok('section/icon slot id = ' + sectionId[1]);

console.log('== manifest ==');
const present = [];
const walk = (d, prefix) => {
  for (const n of fs.readdirSync(d)) {
    const p = path.join(d, n);
    if (fs.statSync(p).isDirectory()) { walk(p, prefix + n + '/'); continue; }
    present.push(prefix + n);
  }
};
walk(DIR, '');
const missing = [];
for (const entry of [...pkg.files, 'package.json']) {
  if (entry.includes('*')) {
    const re = new RegExp('^' + entry.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+') + '$');
    if (!present.some((r) => re.test(r))) missing.push(entry);
  } else if (!fs.existsSync(path.join(DIR, entry))) missing.push(entry);
}
if (missing.length) bad('files manifest lists missing entries: ' + missing.join(', '));
else ok(pkg.files.length + ' manifest entries present');

console.log('== locale metadata ==');
for (const loc of ['en', 'zh']) {
  const meta = JSON.parse(read('locale/' + loc + '.json')).meta;
  if (!meta || !meta.title || !meta.description || !meta.detail) bad('locale/' + loc + '.json lacks meta.title/description/detail');
  else if (!fs.existsSync(path.join(DIR, meta.detail))) bad('locale/' + loc + '.json points at a missing ' + meta.detail);
  else ok('locale/' + loc + ' -> ' + meta.detail);
}

console.log('== render smoke test ==');
// The two defects static checks missed — the undeclared `remote` inject and
// the bare `ctx` outside apply — both surfaced only when the section component
// actually rendered. This executes apply() against a mock context and then
// invokes every registered component with stubbed React hooks, so a render-time
// throw fails here instead of on the user's machine.
{
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useRef: (value) => ({ current: value }),
    useCallback: (fn) => fn,
  };
  const registered = [];
  const snapshot = (value) => ({ getSnapshot: () => value, subscribe: () => () => {} });
  const mockCtx = {
    locale: {
      bind: () => () => undefined,
      register: () => () => {},
      subscribe: () => () => {},
      getSnapshot: () => ({ revision: 1 }),
    },
    remote: { $mount: () => Promise.resolve(() => {}) },
    effect: (fn) => { fn(); return () => {}; },
    logger: { warn: () => {} },
    get: () => undefined,
    slots: {
      inject: (key, cb) => { cb(); return () => {}; },
      register: (options, component) => { registered.push({ options, component }); },
      subscribe: () => () => {},
      getVersion: () => 1,
      entries: () => [],
    },
    workspaces: { list: snapshot({ items: [], archivedSessionIds: [], phase: 'ready' }) },
    sessions: { list: snapshot({ ids: [], byId: {}, phase: 'ready' }) },
  };

  let registration = null;
  const window = { __ModuleLoader__: { load: (r) => { registration = r; } } };
  const require = (spec) => {
    if (spec === 'react') return react;
    throw new Error('unexpected module request: ' + spec);
  };
  try {
    // The bundle registers synchronously through the captured loader.
    const runner = new Function('window', 'require', read('client.js'));
    runner(window, require);
    if (!registration) bad('client.js never registered with the module loader');
    else {
      const face = registration.factory(require);
      if (!face || typeof face.apply !== 'function') bad('factory did not return an apply()');
      else {
        face.apply(mockCtx);
        if (registered.length === 0) bad('apply() registered no slot components');
        for (const { options, component } of registered) {
          try {
            const element = component(options, {});
            if (element === undefined || element === null) bad(options.name + ' rendered nothing');
            else ok(options.name + ' renders against a mock context');
          } catch (error) {
            bad(options.name + ' throws at render time: ' + error.message);
          }
        }
      }
    }
  } catch (error) {
    bad('client bundle failed to load or apply: ' + error.message);
  }
}

console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: ALL OK');
process.exit(failed ? 1 : 0);