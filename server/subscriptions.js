/**
 * @import { BdPriority } from './bd-queue.js'
 * @import { FetchListResult } from './list-adapters.js'
 */
import { hash } from 'node:crypto';

/**
 * @typedef {{
 *   type: string,
 *   params?: Record<string, string | number | boolean>
 * }} SubscriptionSpec
 */

/**
 * One client that follows one list. `loaded` turns true with its first
 * snapshot.
 *
 * @typedef {{
 *   id: string,
 *   key: string,
 *   spec: SubscriptionSpec,
 *   loaded: boolean,
 *   push: (type: 'snapshot' | 'upsert' | 'delete' | 'list-error', fields: Record<string, unknown>) => void
 * }} Subscription
 */

/**
 * @typedef {(spec: SubscriptionSpec, priority: BdPriority) => Promise<FetchListResult>} FetchList
 */

/**
 * Generate a stable subscription key string from a spec. Sorts params keys.
 *
 * @param {SubscriptionSpec} spec
 * @returns {string}
 */
export function keyOf(spec) {
  const type = String(spec.type || '').trim();
  /** @type {Record<string, string>} */
  const flat = {};
  if (spec.params && typeof spec.params === 'object') {
    const keys = Object.keys(spec.params).sort();
    for (const k of keys) {
      const v = spec.params[k];
      flat[k] = String(v);
    }
  }
  const enc = new URLSearchParams(flat).toString();
  return enc.length > 0 ? `${type}?${enc}` : type;
}

/**
 * Compute a delta between previous and next item maps.
 *
 * @param {Map<string, string>} prev
 * @param {Map<string, string>} next
 * @returns {{ added: string[], updated: string[], removed: string[] }}
 */
export function computeDelta(prev, next) {
  /** @type {string[]} */
  const added = [];
  /** @type {string[]} */
  const updated = [];
  /** @type {string[]} */
  const removed = [];

  for (const [id, content] of next) {
    if (!prev.has(id)) {
      added.push(id);
    } else if (prev.get(id) !== content) {
      updated.push(id);
    }
  }
  for (const id of prev.keys()) {
    if (!next.has(id)) {
      removed.push(id);
    }
  }
  return { added, updated, removed };
}

/**
 * Map each item to a hash of its content. `updated_at` is not enough to find
 * changes: `bd` leaves it alone when a label or a dependency changes.
 *
 * @param {Array<{ id: string } & Record<string, unknown>>} items
 * @returns {Map<string, string>}
 */
export function toItemsMap(items) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const it of items) {
    if (it && typeof it.id === 'string') {
      map.set(it.id, hash('sha1', JSON.stringify(it)));
    }
  }
  return map;
}

/**
 * A list of issues and everybody who follows it.
 */
export class FollowedList {
  /** @type {Set<Subscription>} */
  subscribers = new Set();
  /** @type {Map<string, string>} */
  #hashes = new Map();
  /** @type {Promise<FetchListResult> | null} */
  #running = null;
  #fetchList;

  /**
   * @param {SubscriptionSpec} spec
   * @param {FetchList} fetchList
   */
  constructor(spec, fetchList) {
    this.spec = spec;
    this.#fetchList = fetchList;
  }

  get is_loading() {
    return this.#running !== null;
  }

  /**
   * Load the list and send every subscriber what it does not have yet. Shares
   * the load that is running.
   *
   * @param {BdPriority} [priority]
   */
  load(priority = 'interactive') {
    this.#running ??= this.#run(priority).finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  /**
   * Load the list after a change, which the load that is running may have
   * missed.
   *
   * @param {BdPriority} priority
   */
  async reload(priority) {
    await this.#running;
    return this.load(priority);
  }

  /** @param {BdPriority} priority */
  async #run(priority) {
    const result = await this.#fetchList(this.spec, priority);
    // Everybody who has the issue learns that it is deleted.
    const is_gone = !result.ok && result.error.code === 'not_found';
    if (!result.ok && !is_gone) {
      for (const subscription of this.subscribers) {
        if (subscription.loaded) {
          subscription.push('list-error', { error: result.error });
        }
      }
      return result;
    }
    const items = result.ok ? result.items : [];
    const hashes = toItemsMap(items);
    const { added, updated, removed } = computeDelta(this.#hashes, hashes);
    this.#hashes = hashes;
    const changed_ids = new Set([...added, ...updated]);
    const changed = items.filter(({ id }) => changed_ids.has(id));
    for (const subscription of this.subscribers) {
      if (!subscription.loaded) {
        if (result.ok) {
          subscription.loaded = true;
          subscription.push('snapshot', { issues: items });
        }
        continue;
      }
      for (const issue of changed) {
        subscription.push('upsert', { issue });
      }
      for (const issue_id of removed) {
        subscription.push('delete', { issue_id });
      }
    }
    return result;
  }
}
