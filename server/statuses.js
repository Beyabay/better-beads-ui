/**
 * @import { CustomStatus } from '../app/protocol.js'
 */
import { parseCustomStatusList } from '../app/protocol.js';
import { runBdJson } from './bd.js';
import { debug } from './logging.js';

const log = debug('statuses');

/**
 * How long a workspace's custom statuses are reused before `bd statuses` is
 * asked again. Short, so `bd config set status.custom` is picked up without
 * a restart, yet long enough that a burst of list refreshes shares one call.
 */
const CUSTOM_STATUSES_TTL_MS = 10_000;

/** @type {Map<string, { expires_at: number, value: Promise<CustomStatus[]> }>} */
const CACHE = new Map();

/**
 * The custom statuses configured for a workspace (`status.custom`), as `bd
 * statuses --json` reports them. Resolves to an empty list when bd cannot
 * answer (e.g. a bd release without the `statuses` command), so callers fall
 * back to the built-in statuses.
 *
 * @param {{ cwd?: string }} [options]
 * @returns {Promise<CustomStatus[]>}
 */
export function getCustomStatuses(options = {}) {
  const key = options.cwd || '';
  const now = Date.now();
  const cached = CACHE.get(key);
  if (cached && cached.expires_at > now) {
    return cached.value;
  }
  const value = loadCustomStatuses(options.cwd);
  CACHE.set(key, { expires_at: now + CUSTOM_STATUSES_TTL_MS, value });
  return value;
}

/**
 * Forget cached custom statuses so the next lookup asks bd again.
 */
export function clearCustomStatusesCache() {
  CACHE.clear();
}

/**
 * @param {string | undefined} cwd
 * @returns {Promise<CustomStatus[]>}
 */
async function loadCustomStatuses(cwd) {
  try {
    const res = await runBdJson(['statuses', '--json'], { cwd });
    if (!res || res.code !== 0 || !('stdoutJson' in res)) {
      log('bd statuses failed code=%s', res?.code);
      return [];
    }
    const { custom_statuses } = /** @type {{ custom_statuses?: unknown }} */ (
      res.stdoutJson ?? {}
    );
    return parseCustomStatusList(custom_statuses);
  } catch (err) {
    log('bd statuses threw: %o', err);
    return [];
  }
}
