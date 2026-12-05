/**
 * Host half of the workspace archive bundle.
 *
 * Owns one service (`workspaceArchiveSettings`) exposed to the browser as the
 * `ctx.remote.workspaceArchive` namespace with three methods:
 *
 *   - `getPolicy()`      — the effective policy: the default idle-age
 *                         threshold plus every workspace's own override;
 *   - `setDefault({hours})`   — the threshold for workspaces without one;
 *   - `setWorkspace({workspaceId, hours})` — one workspace's own threshold;
 *                         hours <= 0 removes the override.
 *
 * Every write goes through the config editor (`editor.edit(entry, ...)`) —
 * never by rewriting the profile's cordis.patch.yml, which belongs to the user
 * and holds other plugins' rows.
 *
 * No schemastery `Config` schema is declared: this bundle installs from a
 * local directory whose node_modules does not resolve
 * `@deepseek-ai/schemastery`, so an activation-time schema import fails with
 * `ERR_MODULE_NOT_FOUND`. The row's defaults are declared in
 * `cordis.patch.yml` instead and every write is validated here — the same
 * bounds a schema would have enforced, with the same rejection on a value a
 * higher profile layer overrides.
 *
 * Because no `.volatile()` field is declared, a config edit restarts this
 * plugin so `apply` rebuilds its state; the browser only ever sees a rejected
 * request or a fresh policy, never a half-applied one.
 */
import { METHOD_NAMES, NAMESPACE, SERVICE_KEY } from './methods.js'

export const inject = ['configEditor']

/** Default idle-age threshold; matches the value declared in cordis.patch.yml. */
const DEFAULT_HOURS = 24

/** Inclusive bounds a threshold must satisfy, in hours (1 hour to 1 year). */
const MIN_HOURS = 1
const MAX_HOURS = 8760

/** Longest accepted workspace id, so a malformed row cannot bloat the config. */
const MAX_ID_LENGTH = 200

/**
 * Clamp one hour value into the enforced range.
 * @param value - raw value from config or a request.
 * @returns an integer within [MIN_HOURS, MAX_HOURS], or 0 when unusable.
 */
function clampHours(value) {
  const hours = Math.floor(Number(value))
  if (!Number.isFinite(hours) || hours < MIN_HOURS) return 0
  return Math.min(MAX_HOURS, hours)
}

/**
 * Normalise the per-workspace override map from config.
 * Unknown shapes, out-of-range values and over-long ids are dropped rather
 * than thrown on: a stale row must not break reading the policy.
 * @param value - raw config value.
 * @returns a clean `{ [workspaceId]: hours }` record.
 */
function normalizeOverrides(value) {
  const out = {}
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [id, hours] of Object.entries(value)) {
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH) continue
    const clamped = clampHours(hours)
    if (clamped > 0) out[id] = clamped
  }
  return out
}

export function apply(ctx, config) {
  const entry = ctx.fiber.entry

  /**
   * Effective policy from the live config, so a restart after a persisted
   * edit is picked up on the first request.
   * @returns `{ defaultHours, byWorkspace }`.
   */
  const readPolicy = () => ({
    defaultHours: clampHours(config?.defaultArchiveAgeHours) || DEFAULT_HOURS,
    byWorkspace: normalizeOverrides(config?.archiveAgeHours),
  })

  const service = {
    /** @returns the effective archive-age policy. */
    getPolicy() {
      return readPolicy()
    },

    /**
     * Persist the default threshold.
     * @param request - the requested value in hours.
     * @returns the newly effective policy.
     */
    async setDefault(request) {
      const editor = ctx.get('configEditor')
      if (entry === undefined || editor === undefined) {
        throw new Error('Configuration cannot be saved in this profile')
      }
      const hours = clampHours(request?.hours)
      if (hours <= 0) {
        throw new Error(`archive age must be between ${MIN_HOURS} and ${MAX_HOURS} hours`)
      }
      try {
        await editor.edit(entry, (current) => ({ ...current, defaultArchiveAgeHours: hours }))
      } catch (error) {
        // A rejection or a missing editor is reported, never claimed as saved.
        throw new Error(`archive default threshold not saved: ${error?.message ?? error}`)
      }
      return readPolicy()
    },

    /**
     * Persist one workspace's own threshold, or clear its override.
     * @param request - workspace identity and hours; hours <= 0 clears it.
     * @returns the newly effective policy.
     */
    async setWorkspace(request) {
      const editor = ctx.get('configEditor')
      if (entry === undefined || editor === undefined) {
        throw new Error('Configuration cannot be saved in this profile')
      }
      const workspaceId = typeof request?.workspaceId === 'string' ? request.workspaceId.trim() : ''
      if (workspaceId.length === 0 || workspaceId.length > MAX_ID_LENGTH) {
        throw new Error('a workspace id is required')
      }
      const hours = clampHours(request?.hours)
      try {
        await editor.edit(entry, (current) => {
          const next = { ...current }
          const overrides = normalizeOverrides(current?.archiveAgeHours)
          if (hours > 0) overrides[workspaceId] = hours
          else delete overrides[workspaceId]
          next.archiveAgeHours = overrides
          return next
        })
      } catch (error) {
        throw new Error(`workspace archive threshold not saved: ${error?.message ?? error}`)
      }
      return readPolicy()
    },
  }

  // Binding read by the typert gateway: service must be the receiver itself.
  Object.defineProperty(service, 'typertRemote', {
    value: Object.freeze({ service, serviceKey: SERVICE_KEY, namespace: NAMESPACE }),
    enumerable: true,
  })

  const provide = typeof ctx.provide === 'function'
    ? ctx.provide.bind(ctx)
    : ctx.reflect.provide.bind(ctx.reflect)
  provide(SERVICE_KEY, service)

  // Guard against the method table and the service drifting apart.
  const missing = METHOD_NAMES.filter((name) => typeof service[name] !== 'function')
  if (missing.length > 0) ctx.logger.warn(`Remote 方法未实现：${missing.join(', ')}`)
}