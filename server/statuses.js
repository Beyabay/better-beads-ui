/**
 * @import { CustomStatus } from '../app/protocol.js'
 */
import { parseCustomStatusList } from '../app/protocol.js';
import { inBdTurn } from './bd-queue.js';
import { runBdJson } from './bd.js';
import { debug } from './logging.js';

const log = debug('statuses');

/**
 * How long a workspace's custom statuses are reused before `bd statuses` is
 * asked again. Short, so `bd config set status.custom` is picked up without
 * a restart, yet long enough that a burst of list refreshes shares one call.
 */
const CUSTOM_STATUSES_TTL_MS = 10_000;

/** @type {Map<string, { expires_at: number, value: CustomStatus[] }>} */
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
export async function getCustomStatuses(options = {}) {
  const { cwd = '' } = options;
  return (
    cachedStatuses(cwd) ??
    inBdTurn(async () => {
      // The call before this one may have asked the same.
      const cached = cachedStatuses(cwd);
      if (cached) {
        return cached;
      }
      const value = await loadCustomStatuses(options.cwd);
      const expires_at = Date.now() + CUSTOM_STATUSES_TTL_MS;
      CACHE.set(cwd, { expires_at, value });
      return value;
    })
  );
}

/** @param {string} cwd */
function cachedStatuses(cwd) {
  const cached = CACHE.get(cwd);
  return cached && cached.expires_at > Date.now() ? cached.value : null;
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
