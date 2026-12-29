/**
 * @import { IssueLite } from './list-selectors.js'
 */
import { debug } from '../utils/logging.js';
import { createSubscriptionIssueStore } from './subscription-issue-store.js';

/**
 * @typedef {{ type: string, params?: Record<string, string | number | boolean> }} ListSpec
 */

/**
 * The name of a list, equal for equal specs. The server's `keyOf` makes the
 * same one.
 *
 * @param {ListSpec} spec
 */
export function listKey({ type, params = {} }) {
  const query = new URLSearchParams(
    Object.keys(params)
      .sort()
      .map((name) => [name, String(params[name])])
  ).toString();
  return query ? `${type}?${query}` : type;
}

/**
 * Registry managing per-subscription issue stores. Stores receive full-issue
 * push envelopes (snapshot/upsert/delete) per subscription id and expose
 * read-only snapshots for rendering.
 */
export function createSubscriptionIssueStores() {
  const log = debug('issue-stores');
  /** @type {Map<string, ReturnType<typeof createSubscriptionIssueStore>>} */
  const stores_by_id = new Map();
  /** @type {Map<string, string>} */
  const key_by_id = new Map();
  /** @type {Set<(client_id: string) => void>} */
  const listeners = new Set();

  /**
   * @param {string} client_id
   */
  function emit(client_id) {
    for (const fn of Array.from(listeners)) {
      try {
        fn(client_id);
      } catch {
        // ignore
      }
    }
  }

  /**
   * @param {(client_id: string) => void} fn
   */
  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /**
   * @param {string | string[]} client_ids
   * @param {(client_id: string) => void} fn
   */
  function subscribeFor(client_ids, fn) {
    const raw_ids = Array.isArray(client_ids) ? client_ids : [client_ids];
    const wanted_ids = new Set(
      raw_ids.map((value) => String(value || '')).filter(Boolean)
    );
    if (wanted_ids.size === 0) {
      return () => {};
    }
    return subscribe((changed_client_id) => {
      if (wanted_ids.has(changed_client_id)) {
        fn(changed_client_id);
      }
    });
  }

  /**
   * Make sure there is a store for a list. Another list under the same id gets
   * a new store, because its revisions start again.
   *
   * @param {string} client_id
   * @param {ListSpec} [spec]
   */
  function register(client_id, spec) {
    const key = spec ? listKey(spec) : '';
    const prev_key = key_by_id.get(client_id) || '';
    log('register %s key=%s (prev=%s)', client_id, key, prev_key);
    if (prev_key && key && prev_key !== key) {
      unregister(client_id);
    }
    if (!stores_by_id.has(client_id)) {
      const store = createSubscriptionIssueStore(client_id);
      stores_by_id.set(client_id, store);
      store.subscribe(() => emit(client_id));
    }
    key_by_id.set(client_id, key);
  }

  /**
   * @param {string} client_id
   */
  function unregister(client_id) {
    log('unregister %s', client_id);
    stores_by_id.get(client_id)?.dispose();
    stores_by_id.delete(client_id);
    key_by_id.delete(client_id);
  }

  return {
    register,
    unregister,
    /**
     * Forget the issues of a list, and tell the views.
     *
     * @param {string} client_id
     */
    clear(client_id) {
      const key = key_by_id.get(client_id) || '';
      unregister(client_id);
      register(client_id);
      key_by_id.set(client_id, key);
      emit(client_id);
    },
    /**
     * The next snapshot of a list comes from a new connection, which counts its
     * revisions from the start.
     *
     * @param {string} client_id
     */
    expectSnapshot(client_id) {
      stores_by_id.get(client_id)?.expectSnapshot();
    },
    /**
     * Hand a push of the server to the store of its list. A push for a list
     * that was replaced in the meantime names another key.
     *
     * @param {{ id: string, key?: string }} push
     */
    applyPush(push) {
      const is_current =
        push.key === undefined || push.key === key_by_id.get(push.id);
      if (is_current) {
        stores_by_id.get(push.id)?.applyPush(/** @type {any} */ (push));
      }
    },
    /**
     * @param {string} client_id
     */
    getStore(client_id) {
      return stores_by_id.get(client_id) || null;
    },
    /**
     * @param {string} client_id
     * @returns {IssueLite[]}
     */
    snapshotFor(client_id) {
      const s = stores_by_id.get(client_id);
      return s ? /** @type {IssueLite[]} */ (s.snapshot().slice()) : [];
    },
    /**
     * @param {(client_id: string) => void} fn
     */
    subscribe,
    /**
     * @param {string | string[]} client_ids
     * @param {(client_id: string) => void} fn
     */
    subscribeFor
  };
}

/**
 * Whether a list is still on its way. A change to one issue can arrive before
 * the list does, so a few issues do not mean the list is there.
 *
 * @param {{ getStore?: (client_id: string) => { hasSnapshot?: () => boolean } | null } | undefined} issue_stores
 * @param {string} client_id
 * @returns {boolean}
 */
export function isLoading(issue_stores, client_id) {
  return issue_stores?.getStore?.(client_id)?.hasSnapshot?.() === false;
}
