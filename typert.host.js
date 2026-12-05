/**
 * Hand-written Typert manifest for the archive-threshold policy half.
 *
 * DSH's `@deepseek-ai/dsh-typert-loader` discovers this file through the
 * package's `./typert` export and registers each invocation as a callable
 * Remote endpoint (the `/api/<namespace>/<method>` route the browser uses).
 * Without this manifest the client's `ctx.remote.workspaceArchive` calls 404.
 *
 * The method table lives in `methods.js` and is shared with `index.js`, so a
 * method can never be declared here without the matching service implementing
 * it.
 */
import { METHODS, NAMESPACE, PACKAGE, SERVICE_KEY, TYPE_BASE } from './methods.js'

function parseNumber(v) {
  if (v === undefined || v === null) return v
  const n = Number(v)
  if (!Number.isFinite(n)) throw new TypeError('expected a finite number')
  return n
}

function parseString(v) {
  if (v === undefined || v === null) return v
  if (typeof v !== 'string') throw new TypeError('expected a string')
  return v
}

const factories = {
  number: () => ({ parse: parseNumber }),
  string: () => ({ parse: parseString }),
}

const pass = () => ({ parse: (v) => v })

const codec = (typeSymbol, type) => ({
  mode: 'strict',
  typeSymbol,
  create: factories[type] ?? pass,
})

const invocations = METHODS.map((m) => ({
  id: `${PACKAGE}#${NAMESPACE}/${m.method}`,
  service: SERVICE_KEY,
  namespace: NAMESPACE,
  method: m.method,
  invocation: { kind: 'direct' },
  parameters: m.params.map((p) => ({
    name: p.name,
    wire: p.name,
    source: 'json',
    codec: codec(`${TYPE_BASE}#${p.type}`, p.type),
  })),
  result: codec(`${TYPE_BASE}#${m.result}`),
}))

export const TYPERT = {
  package: PACKAGE,
  face: 'host',
  schemas: [],
  invocations,
  model: { services: [], events: [], objects: [] },
}

export default TYPERT