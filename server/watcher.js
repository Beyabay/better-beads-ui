import fs from 'node:fs';
import path from 'node:path';
import { findEmbeddedDoltManifest, resolveWorkspaceDatabase } from './db.js';
import { debug } from './logging.js';

const log = debug('watcher');

/** The time between two checks where the database is. */
const LOOKUP_MS = 2000;

/** Files that a Dolt server run by `bd` also writes when no issue changes. */
const NOISE = /^dolt-server\.|\.lock$/;

/**
 * @typedef {{ db_path: string, manifest_path: string | null }} Target
 */

/**
 * Watch the resolved workspace database target and invoke a callback after a
 * debounce window.
 *
 * For SQLite workspaces this watches the DB file's parent directory and filters
 * by file name. For embedded Dolt this compares the content of the database
 * manifest, because `bd` touches files in `.beads` even when it only reads. For
 * other backends this watches the workspace `.beads` directory.
 *
 * A database that is created, moved or removed later is noticed too.
 *
 * With embedded Dolt, `debounce_ms` is the time between two checks.
 *
 * @param {string} root_dir - Project root directory (starting point for resolution).
 * @param {() => void} onChange - Called when changes are detected.
 * @param {{ debounce_ms?: number, cooldown_ms?: number, explicit_db?: string }} [options]
 * @returns {{ close: () => void, rebind: (opts?: { root_dir?: string, explicit_db?: string }) => void, path: string }}
 */
export function watchDb(root_dir, onChange, options = {}) {
  const debounce_ms = options.debounce_ms ?? 250;
  const cooldown_ms = options.cooldown_ms ?? 1000;

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {Target | null} */
  let watched = null;
  let stopWatching = () => {};
  let cooldown_until = 0;
  let current_root = root_dir;
  let current_explicit = options.explicit_db;

  const report = () => {
    onChange();
    cooldown_until = Date.now() + cooldown_ms;
  };

  /**
   * Report a change after the debounce window and not before the cooldown ends.
   */
  const schedule = () => {
    clearTimeout(timer);
    const cooldown_left = cooldown_until - Date.now();
    timer = setTimeout(report, Math.max(debounce_ms, cooldown_left));
    timer.unref();
  };

  const unwatch = () => {
    stopWatching();
    stopWatching = () => {};
    watched = null;
  };

  /**
   * Call onChange when the content of a Dolt manifest changes. A change made
   * during the cooldown is reported once the cooldown is over.
   *
   * @param {string} manifest_path
   */
  const watchManifest = (manifest_path) => {
    let last_manifest = readManifest(manifest_path);
    const manifest_timer = setInterval(() => {
      if (Date.now() < cooldown_until) {
        return;
      }
      const manifest = readManifest(manifest_path);
      if (manifest === null || manifest === last_manifest) {
        return;
      }
      last_manifest = manifest;
      log('dolt manifest changed');
      report();
    }, debounce_ms);
    manifest_timer.unref();
    return () => clearInterval(manifest_timer);
  };

  /**
   * Report the changes in the folder of the database.
   *
   * @param {string} db_path
   */
  const watchFolder = (db_path) => {
    const is_folder = pathIsDirectory(db_path);
    const dir = is_folder ? db_path : path.dirname(db_path);
    const file = is_folder ? '' : path.basename(db_path);
    const watcher = fs.watch(dir, { persistent: true }, (type, filename) => {
      // Windows repeats this event without end once the folder is deleted.
      if (type === 'rename' && !pathIsDirectory(dir)) {
        log('%s is gone', dir);
        unwatch();
        return;
      }
      const name = String(filename ?? '');
      if ((file && name && name !== file) || NOISE.test(name)) {
        return;
      }
      log('fs %s %s', type, name);
      schedule();
    });
    watcher.on('error', (err) => {
      log('lost the watcher of %s %o', dir, err);
      unwatch();
    });
    return () => watcher.close();
  };

  /**
   * Watch the database where it is now.
   *
   * @returns {boolean} Whether this is another database than before.
   */
  const lookup = () => {
    const target = findTarget(current_root, current_explicit);
    if (
      target?.db_path === watched?.db_path &&
      target?.manifest_path === watched?.manifest_path
    ) {
      return false;
    }
    unwatch();
    if (!target) {
      log('the database of %s is gone', current_root);
      return false;
    }
    try {
      stopWatching = target.manifest_path
        ? watchManifest(target.manifest_path)
        : watchFolder(target.db_path);
    } catch (err) {
      log('unable to watch %s %o', target.db_path, err);
      return false;
    }
    log('watching %s', target.db_path);
    watched = target;
    return true;
  };

  lookup();
  if (!watched) {
    log(
      'no workspace database for %s – Hint: set --db, export BEADS_DB, or run `bd init` in your workspace.',
      root_dir
    );
  }
  const lookup_timer = setInterval(() => {
    if (lookup()) {
      schedule();
    }
  }, LOOKUP_MS);
  lookup_timer.unref();

  return {
    get path() {
      return watched?.db_path ?? '';
    },
    /**
     * Stop watching and drop a change that was not reported yet.
     */
    close() {
      clearTimeout(timer);
      clearInterval(lookup_timer);
      unwatch();
    },
    /**
     * Re-resolve and reattach watcher when root_dir or explicit_db changes.
     *
     * @param {{ root_dir?: string, explicit_db?: string }} [opts]
     */
    rebind(opts = {}) {
      current_root = opts.root_dir ?? root_dir;
      current_explicit = opts.explicit_db ?? options.explicit_db;
      if (lookup()) {
        cooldown_until = 0;
      }
    }
  };
}

/**
 * @param {string} root_dir
 * @param {string | undefined} explicit_db
 * @returns {Target | null} Null while there is no database.
 */
function findTarget(root_dir, explicit_db) {
  const { path: db_path, exists } = resolveWorkspaceDatabase({
    cwd: root_dir,
    explicit_db
  });
  const dir = pathIsDirectory(db_path) ? db_path : path.dirname(db_path);
  const manifest_path =
    findEmbeddedDoltManifest(dir) ??
    // BEADS_DB may name the folder of the database inside `.beads`.
    findEmbeddedDoltManifest(path.dirname(dir));
  return exists || manifest_path ? { db_path, manifest_path } : null;
}

/**
 * @param {string} file_path
 */
function pathIsDirectory(file_path) {
  try {
    return fs.statSync(file_path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Read a Dolt manifest, which `bd` may be replacing at this moment.
 *
 * @param {string} manifest_path
 * @returns {string | null} The content, or null while it can't be read.
 */
function readManifest(manifest_path) {
  try {
    return fs.readFileSync(manifest_path, 'utf8');
  } catch {
    return null;
  }
}
