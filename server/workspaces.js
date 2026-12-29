/**
 * @import { BdPriority } from './bd.js'
 * @import { FetchListResult } from './list-adapters.js'
 * @import { Subscription, SubscriptionSpec } from './subscriptions.js'
 */
import path from 'node:path';
import { runBdJson } from './bd.js';
import { resolveWorkspaceDatabase } from './db.js';
import { fetchListForSubscription } from './list-adapters.js';
import { debug } from './logging.js';
import { FollowedList } from './subscriptions.js';

const log = debug('workspaces');
const CACHE_LIMIT = 500;

/**
 * Report the changes of the database of a folder until closed.
 *
 * @typedef {(root_dir: string, onChange: () => void) => { close: () => void }} WatchDatabase
 */

/**
 * @typedef {{ ok: true, items: unknown[] } | { ok: false, error: { code: string, message: string } }} CommentsResult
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
  /** @type {() => { close: () => void }} */
  #watch;
  /** @type {Map<string, FollowedList>} */
  #lists = new Map();
  /** @type {Map<string, FetchListResult>} */
  #issue_details = new Map();
  /** @type {Map<string, CommentsResult>} */
  #comments = new Map();
  #cache_generation = 0;

  /**
   * @param {string} root_dir
   * @param {string} db_path
   * @param {(workspace: Workspace) => { close: () => void }} watch
   */
  constructor(root_dir, db_path, watch) {
    this.root_dir = root_dir;
    this.db_path = db_path;
    this.#watch = () => watch(this);
    /** @type {ReturnType<typeof setTimeout> | null} */
    this.refresh_timer = null;
    /** @type {{ resolve: () => void } | null} */
    this.mutation_gate = null;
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
      this.#watcher = this.#watch();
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

  /** Load every list again that somebody follows. */
  async refreshLists() {
    this.clearCaches();
    await Promise.all(
      Array.from(this.#lists, async ([key, list]) => {
        const is_detail = list.spec.type === 'issue-detail';
        await list.reload(is_detail ? 'interactive' : 'background');
        this.#dropUnused(key, list);
      })
    );
  }

  /**
   * The comments of an issue.
   *
   * @param {string} id
   * @returns {Promise<CommentsResult>}
   */
  getComments(id) {
    return this.#cached(this.#comments, id, async () => {
      const args = ['comments', id, '--json'];
      const res = await runBdJson(args, { cwd: this.root_dir });
      if (res.code !== 0) {
        const message = res.stderr || 'bd failed';
        return { ok: false, error: { code: 'bd_error', message } };
      }
      const items = Array.isArray(res.stdoutJson) ? res.stdoutJson : [];
      return { ok: true, items };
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

  /**
   * @param {string} start_dir - The workspace of a new connection.
   * @param {(workspace: Workspace) => { close: () => void }} watch
   */
  constructor(start_dir, watch) {
    this.start_dir = start_dir;
    this.watch = watch;
  }

  /** @param {string} dir */
  get(dir) {
    const root_dir = path.resolve(dir);
    const db_path = resolveWorkspaceDatabase({ cwd: root_dir }).path;
    const key = `${root_dir}\0${db_path}`;
    let workspace = this.#by_key.get(key);
    if (!workspace) {
      log('open %s (%s)', root_dir, db_path);
      workspace = new Workspace(root_dir, db_path, this.watch);
      this.#by_key.set(key, workspace);
    }
    return workspace;
  }
}
