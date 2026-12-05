/**
 * Single source of truth for the threshold-policy Remote method surface.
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
 *  - `getPolicy`   — the effective policy: the default threshold plus each
 *                    workspace's own override.
 *  - `setDefault`  — the threshold every workspace without its own uses.
 *  - `setWorkspace`— one workspace's own threshold; hours <= 0 removes the
 *                    override and returns that workspace to the default.
 */
export const METHODS = [
  { method: 'getPolicy', params: [], result: 'Policy' },
  { method: 'setDefault', params: [{ name: 'hours', type: 'number' }], result: 'Policy' },
  {
    method: 'setWorkspace',
    params: [
      { name: 'workspaceId', type: 'string' },
      { name: 'hours', type: 'number' },
    ],
    result: 'Policy',
  },
]

export const METHOD_NAMES = METHODS.map((m) => m.method)

export default METHODS