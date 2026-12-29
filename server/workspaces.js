import path from 'node:path';
import { resolveWorkspaceDatabase } from './db.js';
import { debug } from './logging.js';
import { SubscriptionRegistry } from './subscriptions.js';

const log = debug('workspaces');

/**
 * Report the changes of the database of a folder until closed.
 *
 * @typedef {(root_dir: string, onChange: () => void) => { close: () => void }} WatchDatabase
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

  /**
   * @param {string} root_dir
   * @param {string} db_path
   * @param {(workspace: Workspace) => { close: () => void }} watch
   */
  constructor(root_dir, db_path, watch) {
    this.root_dir = root_dir;
    this.db_path = db_path;
    this.#watch = () => watch(this);
    this.registry = new SubscriptionRegistry();
    /** @type {Map<string, { items: any[] }>} */
    this.issue_details = new Map();
    /** @type {Map<string, unknown[]>} */
    this.comments = new Map();
    this.cache_generation = 0;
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
    this.issue_details.clear();
    this.comments.clear();
    this.cache_generation += 1;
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
