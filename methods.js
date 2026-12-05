/**
 * Single source of truth for the archive-threshold Remote method surface.
 *
 * Imported by:
 *   - `typert.host.js` (builds the host Typert manifest),
 *   - `index.js` (asserts the service implements everything declared here),
 *   - `client.js` keeps its own descriptor list (it must not import host files)
 *     but validates the mounted API against the same method names at startup.
 *
 * Adding a method here and implementing it on the service is enough for the
 * host half; the client adds one descriptor line and the runtime check will
 * report any drift instead of leaking a silent 404.
 */

/** Package name, used to address this plugin's Typert contributions. */
export const PACKAGE = 'dsh-workspace-archive-age'

/** Host service key the gateway binds to the `workspaceArchive` namespace. */
export const SERVICE_KEY = 'workspaceArchiveSettings'

/** Remote namespace this plugin owns. */
export const NAMESPACE = 'workspaceArchive'

/** Base type symbol prefix the manifest uses for params and results. */
export const TYPE_BASE = `${PACKAGE}/types`

/**
 * Method table: every entry is one Remote invocation.
 *
 *  - `getThreshold` — the effective idle-age threshold.
 *  - `setThreshold` — persist it (1 hour to 1 year).
 */
export const METHODS = [
  { method: 'getThreshold', params: [], result: 'Threshold' },
  { method: 'setThreshold', params: [{ name: 'hours', type: 'number' }], result: 'Threshold' },
]

export const METHOD_NAMES = METHODS.map((m) => m.method)

export default METHODS