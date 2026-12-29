import { debug } from '../utils/logging.js';

/**
 * @typedef {{ type: string, params?: Record<string, string | number | boolean> }} ListSpec
 */

/**
 * @typedef {{ spec: ListSpec, title: string }} WantedList
 */

/**
 * Keep the server subscriptions of the visible view in line with what it needs.
 *
 * `sync` takes the lists the view wants, by client id. It subscribes the
 * missing ones, replaces those whose spec changed and drops the rest. The
 * issue store of a list is registered before its subscription is sent, so the
 * first snapshot always finds it.
 *
 * @param {{
 *   subscribeList: (client_id: string, spec: ListSpec) => Promise<() => Promise<void>>,
 *   register: (client_id: string, spec: ListSpec) => void,
 *   unregister: (client_id: string) => void,
 *   onError: (err: unknown, title: string) => void
 * }} deps
 */
export function createTabSubscriptions({
  subscribeList,
  register,
  unregister,
  onError
}) {
  const log = debug('tab-subscriptions');
  /** @type {Record<string, WantedList>} */
  let wanted = {};
  /** @type {Map<string, { key: string, unsubscribe: () => Promise<void> }>} */
  const active = new Map();
  /** @type {Map<string, Promise<void>>} */
  const pending = new Map();

  /**
   * @param {string} client_id
   * @param {WantedList} list
   */
  function subscribe(client_id, { spec, title }) {
    const key = JSON.stringify(spec);
    register(client_id, spec);
    const pending_key = `${client_id}:${key}`;
    if (active.get(client_id)?.key === key || pending.has(pending_key)) {
      return;
    }
    const request = subscribeList(client_id, spec)
      .then((unsubscribe) => {
        active.set(client_id, { key, unsubscribe });
        if (!wanted[client_id]) {
          drop(client_id);
        }
      })
      .catch((err) => {
        log('subscribe %s failed: %o', client_id, err);
        onError(err, title);
      })
      .finally(() => {
        pending.delete(pending_key);
      });
    pending.set(pending_key, request);
  }

  /**
   * @param {string} client_id
   */
  function drop(client_id) {
    const entry = active.get(client_id);
    if (!entry) {
      return;
    }
    active.delete(client_id);
    void entry.unsubscribe().catch(() => {});
    unregister(client_id);
  }

  return {
    /**
     * @param {Record<string, WantedList>} next
     */
    sync(next) {
      wanted = next;
      for (const client_id of [...active.keys()]) {
        if (!wanted[client_id]) {
          drop(client_id);
        }
      }
      for (const [client_id, list] of Object.entries(wanted)) {
        subscribe(client_id, list);
      }
    },

    /**
     * Forget every issue at once, so a snapshot of the previous workspace that
     * is still on its way is dropped.
     */
    clearStores() {
      for (const client_id of Object.keys(wanted)) {
        unregister(client_id);
      }
    },

    /**
     * Unsubscribe everything. Waits for subscriptions in flight, because only
     * a settled one can be unsubscribed.
     */
    async reset() {
      while (pending.size > 0) {
        await Promise.all(pending.values());
      }
      for (const { unsubscribe } of active.values()) {
        void unsubscribe().catch(() => {});
      }
      active.clear();
    },

    pendingKeys() {
      return [...pending.keys()];
    }
  };
}
