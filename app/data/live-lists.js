/**
 * @import { MessageType } from '../protocol.js'
 * @import { ListSpec } from './subscription-issue-stores.js'
 */
import { debug } from '../utils/logging.js';
import { isDisconnected } from '../ws.js';
import { listKey } from './subscription-issue-stores.js';

/**
 * @typedef {{ key: string, spec: ListSpec, onError: (err: unknown) => void }} FollowedList
 */

/**
 * The lists this page follows on the server.
 *
 * The server keeps them per connection and forgets them with it. It obeys the
 * last message about a client id, so nothing here waits for a reply. A store is
 * registered before its request is sent, so the first snapshot finds it.
 *
 * @param {{
 *   send: (type: MessageType, payload?: unknown) => Promise<unknown>,
 *   stores: {
 *     register: (client_id: string, spec: ListSpec) => void,
 *     unregister: (client_id: string) => void,
 *     clear: (client_id: string) => void,
 *     expectSnapshot: (client_id: string) => void
 *   }
 * }} deps
 */
export function createLiveLists({ send, stores }) {
  const log = debug('live-lists');
  /** @type {Map<string, Map<string, FollowedList>>} */
  const groups = new Map();

  /**
   * @param {Map<string, FollowedList>} group
   * @param {string} client_id
   * @param {FollowedList} list
   */
  function follow(group, client_id, list) {
    log('follow %s %s', client_id, list.key);
    group.set(client_id, list);
    const { type, params } = list.spec;
    send('subscribe-list', { id: client_id, type, params }).catch((err) => {
      // After a lost connection `resume` asks again.
      if (group.get(client_id) !== list || isDisconnected(err)) {
        return;
      }
      log('follow %s failed: %o', client_id, err);
      group.delete(client_id);
      list.onError(err);
    });
  }

  function followAgain() {
    for (const group of groups.values()) {
      for (const [client_id, list] of [...group]) {
        follow(group, client_id, { ...list });
      }
    }
  }

  return {
    /**
     * Follow exactly these lists in a group, by client id. Lists it already
     * follows are left alone.
     *
     * @param {string} group_name
     * @param {Record<string, ListSpec>} wanted
     * @param {(err: unknown, client_id: string) => void} [onError]
     */
    sync(group_name, wanted, onError = () => {}) {
      const group = groups.get(group_name) || new Map();
      groups.set(group_name, group);
      for (const client_id of [...group.keys()]) {
        if (!wanted[client_id]) {
          group.delete(client_id);
          stores.unregister(client_id);
          send('unsubscribe-list', { id: client_id }).catch(() => {});
        }
      }
      for (const [client_id, spec] of Object.entries(wanted)) {
        const key = listKey(spec);
        if (group.get(client_id)?.key !== key) {
          stores.register(client_id, spec);
          follow(group, client_id, {
            key,
            spec,
            onError: (err) => onError(err, client_id)
          });
        }
      }
    },

    /** The connection is new: ask for every list again and keep the rows. */
    resume() {
      for (const group of groups.values()) {
        for (const client_id of group.keys()) {
          stores.expectSnapshot(client_id);
        }
      }
      followAgain();
    },

    /** The workspace is new: drop the rows and ask for every list again. */
    restart() {
      for (const group of groups.values()) {
        for (const client_id of group.keys()) {
          stores.clear(client_id);
        }
      }
      followAgain();
    }
  };
}
