/**
 * Host half of the workspace archive bundle.
 *
 * Owns one service (`workspaceArchiveSettings`) exposed to the browser as the
 * `ctx.remote.workspaceArchive` namespace with two methods:
 *
 *   - `getThreshold()` — the effective idle-age threshold;
 *   - `setThreshold(hours)` — persist it (1 hour to 1 year).
 *
 * Every write goes through the config editor (`editor.edit(entry, ...)`) —
 * never by rewriting the profile's cordis.patch.yml, which belongs to the user
 * and holds other plugins' rows.
 *
 * No schemastery `Config` schema is declared: this bundle installs from a
 * local directory whose node_modules does not resolve
 * `@deepseek-ai/schemastery`, so an activation-time schema import fails with
 * `ERR_MODULE_NOT_FOUND`. The row's default is declared in
 * `cordis.patch.yml` instead and every write is validated here — the same
 * bounds a schema would have enforced, with the same rejection on a value a
 * higher profile layer overrides.
 *
 * Because no `.volatile()` field is declared, a config edit restarts this
 * plugin so `apply` rebuilds its state; the browser only ever sees a rejected
 * request or a fresh threshold, never a half-applied one.
 */
import { METHOD_NAMES, NAMESPACE, SERVICE_KEY } from './methods.js'

export const inject = ['configEditor']

/** Default idle-age threshold; matches the value declared in cordis.patch.yml. */
const DEFAULT_HOURS = 24

/** Inclusive bounds a threshold must satisfy, in hours (1 hour to 1 year). */
const MIN_HOURS = 1
const MAX_HOURS = 8760

/**
 * Clamp one hour value into the enforced range.
 * @param value - raw value from config or a request.
 * @returns an integer within [MIN_HOURS, MAX_HOURS], or 0 when unusable.
 */
function clampHours(value) {
  const hours = Math.floor(Number(value));
  if (!Number.isFinite(hours) || hours < MIN_HOURS) return 0;
  return Math.min(MAX_HOURS, hours);
}

export function apply(ctx, config) {
  const entry = ctx.fiber.entry;

  /**
   * Effective threshold from the live config, so a restart after a persisted
   * edit is picked up on the first request.
   * @returns the threshold in hours.
   */
  const readHours = () => clampHours(config?.archiveAgeHours) || DEFAULT_HOURS;

  const service = {
    /** @returns the effective idle-age threshold in hours. */
    getThreshold() {
      return { hours: readHours() };
    },

    /**
     * Persist a new threshold. The gateway dispatches POSITIONALLY — one
     * argument per declared parameter, in order — so this receives the hour
     * value directly, never a `{hours}` wrapper object.
     * @param hours - the requested value in hours.
     * @returns the newly effective threshold.
     */
    async setThreshold(hours) {
      const editor = ctx.get('configEditor');
      if (entry === undefined || editor === undefined) {
        throw new Error('Configuration cannot be saved in this profile');
      }
      const clamped = clampHours(hours);
      if (clamped <= 0) {
        throw new Error(`archive age must be between ${MIN_HOURS} and ${MAX_HOURS} hours`);
      }
      try {
        await editor.edit(entry, (current) => ({ ...current, archiveAgeHours: clamped }));
      } catch (error) {
        // A rejection or a missing editor is reported, never claimed as saved.
        throw new Error(`archive threshold not saved: ${error?.message ?? error}`);
      }
      return { hours: readHours() };
    },
  };

  // Binding read by the typert gateway: service must be the receiver itself.
  Object.defineProperty(service, 'typertRemote', {
    value: Object.freeze({ service, serviceKey: SERVICE_KEY, namespace: NAMESPACE }),
    enumerable: true,
  });

  const provide = typeof ctx.provide === 'function'
    ? ctx.provide.bind(ctx)
    : ctx.reflect.provide.bind(ctx.reflect);
  provide(SERVICE_KEY, service);

  // Guard against the method table and the service drifting apart.
  const missing = METHOD_NAMES.filter((name) => typeof service[name] !== 'function');
  if (missing.length > 0) ctx.logger.warn(`Remote 方法未实现：${missing.join(', ')}`);
}