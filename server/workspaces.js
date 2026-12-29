/**
 * @import { BdPriority } from './bd-queue.js'
 * @import { FetchListResult } from './list-adapters.js'
 * @import { HandlerResult } from './results.js'
 * @import { Subscription, SubscriptionSpec } from './subscriptions.js'
 * @import { IssueId } from './validators.js'
 */
import path from 'node:path';
import { runBdJson } from './bd.js';
import { resolveWorkspaceDatabase } from './db.js';
import { fetchListForSubscription } from './list-adapters.js';
import { debug } from './logging.js';
import { bdFailure } from './results.js';
import { FollowedList } from './subscriptions.js';

const log = debug('workspaces');
const CACHE_LIMIT = 500;

/**
 * Report the changes of the database of a folder until closed.
 *
 * @typedef {(root_dir: string, onChange: () => void) => { close: () => void }} WatchDatabase
 */

/**
 * @typedef {{
 *   watchDb?: WatchDatabase,
 *   refresh_delay_ms?: number
 * }} WorkspaceOptions - Without `watchDb`, only edits made through the server
 *   refresh the lists.
 */

/**
 * A project folder with the lists, caches and pending refreshes of the
 * connections that are on it.
 */
export class Workspace {
  /** @type {Set<object>} */
  #users = new Set();
  /** @type {{ close: () => void } | undefined} */
  #watcher;
  #watchDb;
  #refresh_delay_ms;
  /** @type {{ timer: ReturnType<typeof setTimeout>, due_at: number } | null} */
  #scheduled = null;
  #is_refreshing = false;
  #refresh_again = false;
  /** @type {Map<string, FollowedList>} */
  #lists = new Map();
  /** @type {Map<string, FetchListResult>} */
  #issue_details = new Map();
  /** @type {Map<string, HandlerResult>} */
  #comments = new Map();
  #cache_generation = 0;

  /**
   * @param {string} root_dir
   * @param {string} db_path
   * @param {Required<WorkspaceOptions>} options
   */
  constructor(root_dir, db_path, { watchDb, refresh_delay_ms }) {
    this.root_dir = root_dir;
    this.db_path = db_path;
    this.#watchDb = watchDb;
    this.#refresh_delay_ms = refresh_delay_ms;
  }

  /**
   * Watch the database as long as somebody uses the workspace.
   *
   * @param {object} user
   */
  join(user) {
    if (this.#users.size === 0) {
      // Nobody heard of the changes made since the last user left.
      this.clearCaches();
      this.#watcher = this.#watchDb(this.root_dir, () => this.requestRefresh());
    }
    this.#users.add(user);
  }

  /** @param {object} user */
  leave(user) {
    this.#users.delete(user);
    if (this.#users.size === 0) {
      this.#watcher?.close();
      this.#watcher = undefined;
    }
  }

  /**
   * Forget what was read before a change. A read that is still running does
   * not enter the caches of the new generation.
   */
  clearCaches() {
    this.#issue_details.clear();
    this.#comments.clear();
    this.#cache_generation += 1;
  }

  /**
   * Load a list for a new subscriber and keep it up to date.
   *
   * @param {Subscription} subscription
   */
  async follow(subscription) {
    const { key, spec } = subscription;
    let list = this.#lists.get(key);
    if (!list) {
      list = new FollowedList(spec, this.#fetchList);
      this.#lists.set(key, list);
    }
    list.subscribers.add(subscription);
    const result = await list.load();
    this.#dropUnused(key, list);
    return result;
  }

  /** @param {Subscription} subscription */
  unfollow(subscription) {
    const { key } = subscription;
    const list = this.#lists.get(key);
    if (list) {
      list.subscribers.delete(subscription);
      this.#dropUnused(key, list);
    }
  }

  /**
   * Load every followed list again soon, because the database changed. Changes
   * in quick succession share one refresh, and one refresh runs at a time.
   *
   * @param {number} [within_ms] - How long the change may wait at most.
   */
  requestRefresh(within_ms = this.#refresh_delay_ms) {
    this.clearCaches();
    if (this.#is_refreshing) {
      this.#refresh_again = true;
      return;
    }
    const due_at = Date.now() + within_ms;
    if (this.#scheduled) {
      if (this.#scheduled.due_at <= due_at) {
        return;
      }
      clearTimeout(this.#scheduled.timer);
    }
    const timer = setTimeout(() => {
      this.#scheduled = null;
      void this.#refresh();
    }, within_ms);
    timer.unref();
    this.#scheduled = { timer, due_at };
  }

  async #refresh() {
    this.#is_refreshing = true;
    try {
      await Promise.all(
        Array.from(this.#lists, async ([key, list]) => {
          const is_detail = list.spec.type === 'issue-detail';
          await list.reload(is_detail ? 'interactive' : 'background');
          this.#dropUnused(key, list);
        })
      );
    } finally {
      this.#is_refreshing = false;
      if (this.#refresh_again) {
        this.#refresh_again = false;
        this.requestRefresh();
      }
    }
  }

  /**
   * An issue as the detail list has it.
   *
   * @param {IssueId} id
   * @returns {Promise<HandlerResult>}
   */
  async showIssue(id) {
    const spec = { type: 'issue-detail', params: { id } };
    const result = await this.#fetchList(spec, 'interactive');
    if (!result.ok) {
      return result;
    }
    const [issue] = result.items;
    return issue
      ? { ok: true, value: issue }
      : bdFailure(`Issue ${id} not found`);
  }

  /**
   * @param {IssueId} id
   * @returns {Promise<HandlerResult>} The list of comments.
   */
  getComments(id) {
    return this.#cached(this.#comments, id, async () => {
      const args = ['comments', id, '--json'];
      const res = await runBdJson(args, { cwd: this.root_dir });
      if (res.code !== 0) {
        return bdFailure(res.stderr);
      }
      const comments = Array.isArray(res.stdoutJson) ? res.stdoutJson : [];
      return { ok: true, value: comments };
    });
  }

  /**
   * @param {SubscriptionSpec} spec
   * @param {BdPriority} priority
   */
  #fetchList = (spec, priority) => {
    const load = () =>
      fetchListForSubscription(spec, { cwd: this.root_dir, priority });
    return spec.type === 'issue-detail'
      ? this.#cached(this.#issue_details, String(spec.params?.id), load)
      : load();
  };

  /**
   * @template {{ ok: boolean }} T
   * @param {Map<string, T>} cache
   * @param {string} id
   * @param {() => Promise<T>} load
   */
  async #cached(cache, id, load) {
    const cached = cache.get(id);
    if (cached) {
      return cached;
    }
    const generation = this.#cache_generation;
    const result = await load();
    if (result.ok && generation === this.#cache_generation) {
      cache.set(id, result);
      if (cache.size > CACHE_LIMIT) {
        cache.delete(String(cache.keys().next().value));
      }
    }
    return result;
  }

  /**
   * A list that is loading stays, for a client that comes back to it.
   *
   * @param {string} key
   * @param {FollowedList} list
   */
  #dropUnused(key, list) {
    if (
      list.subscribers.size === 0 &&
      !list.is_loading &&
      this.#lists.get(key) === list
    ) {
      this.#lists.delete(key);
    }
  }
}

/**
 * The workspaces of one server. A folder gives the same object each time, as
 * long as its database stays in the same place.
 */
export class Workspaces {
  /** @type {Map<string, Workspace>} */
  #by_key = new Map();

  #options;

  /**
   * @param {string} start_dir - The workspace of a new connection.
   * @param {WorkspaceOptions} [options]
   */
  constructor(start_dir, options = {}) {
    const { watchDb = () => ({ close() {} }), refresh_delay_ms = 75 } = options;
    this.start_dir = start_dir;
    this.#options = { watchDb, refresh_delay_ms };
  }

  /** @param {string} dir */
  get(dir) {
    const root_dir = path.resolve(dir);
    const db_path = resolveWorkspaceDatabase({ cwd: root_dir }).path;
    const key = `${root_dir}\0${db_path}`;
    let workspace = this.#by_key.get(key);
    if (!workspace) {
      log('open %s (%s)', root_dir, db_path);
      workspace = new Workspace(root_dir, db_path, this.#options);
      this.#by_key.set(key, workspace);
    }
    return workspace;
  }
}
