/**
 * @import { ChildProcess } from 'node:child_process'
 * @import { BdCommand } from './bd-binary.js'
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { findBd } from './bd-binary.js';
import { resolveDbPath } from './db.js';
import { debug } from './logging.js';

const log = debug('bd');
const BD_INTERACTIVE_BURST_LIMIT = 4;
/** The oldest bd the UI is tested with. */
const BD_MINIMUM = '1.0.0';
/**
 * Flags the UI wants but not every bd has. Before `--include-dependents`,
 * `bd show` always listed the dependents; before `--tree`, `bd list` never
 * printed a tree. `--brief` only saves time.
 */
const OPTIONAL_FLAGS = ['--include-dependents', '--tree=false', '--brief'];
/** Commands that only read, by their first one or two words. */
const READ_COMMANDS = [
  'list',
  'ready',
  'blocked',
  'show',
  'statuses',
  'epic status',
  'label list-all'
];
const DATABASE_LOCKED = /holds the exclusive lock/;
/** The waits before a call on a locked database is repeated. */
const LOCK_RETRY_MS = [100, 200, 400, 800, 1600];
/** The exit code reported for a bd that a signal ended before it was done. */
const BD_STOPPED = 124;
const BD_NOT_FOUND =
  'bd was not found. Install Beads (https://github.com/gastownhall/beads#-installation), or set the environment variable BD_BIN to the path of bd.';

/**
 * @typedef {'interactive' | 'background'} BdPriority
 * @typedef {{ operation: () => Promise<any>, resolve: (value: any) => void, reject: (error: unknown) => void }} BdQueueTask
 */

/** @type {BdQueueTask[]} */
const bd_queue_interactive = [];
/** @type {BdQueueTask[]} */
const bd_queue_background = [];
let bd_queue_running = false;
let bd_queue_interactive_burst = 0;

/**
 * Get the git user name from git config.
 *
 * @param {{ cwd?: string }} [options]
 * @returns {Promise<string>}
 */
export async function getGitUserName(options = {}) {
  return new Promise((resolve) => {
    const child = spawn('git', ['config', 'user.name'], {
      cwd: options.cwd || process.cwd(),
      shell: false,
      windowsHide: true
    });

    /** @type {string[]} */
    const chunks = [];

    if (child.stdout) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => chunks.push(String(chunk)));
    }

    child.on('error', () => resolve(''));
    child.on('close', (code) => {
      if (code !== 0) {
        resolve('');
        return;
      }
      resolve(chunks.join('').trim());
    });
  });
}

/**
 * The bd in use and the help texts it printed. Replaced when bd was moved,
 * removed or upgraded.
 *
 * @typedef {{ lookup: string, modified_at: number, command: BdCommand, help: Map<string, string> }} BdInstall
 */

/** @type {BdInstall | null} */
let known_bd = null;

/**
 * @returns {BdInstall | null}
 */
function getBdInstall() {
  const lookup = `${process.env.BD_BIN}\0${process.env.PATH}`;
  if (
    known_bd?.lookup === lookup &&
    known_bd.modified_at === modifiedAt(known_bd.command)
  ) {
    return known_bd;
  }
  const command = findBd();
  known_bd = command && {
    lookup,
    modified_at: modifiedAt(command),
    command,
    help: new Map()
  };
  return known_bd;
}

/**
 * @param {BdCommand} command
 */
function modifiedAt({ command, args: [script] }) {
  const stat = fs.statSync(script || command, { throwIfNoEntry: false });
  return stat ? stat.mtimeMs : 0;
}

/**
 * Run the `bd` CLI with provided arguments.
 * Shell is not used to avoid injection; args must be pre-split.
 *
 * @param {string[]} args - Arguments to pass (e.g., ["list", "--json"]).
 * @param {{ cwd?: string, env?: Record<string, string | undefined>, timeout_ms?: number, priority?: BdPriority }} [options]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
export function runBd(args, options = {}) {
  return withBdRunQueue(() => runBdWithRetry(args, options), options.priority);
}

/**
 * The version of the installed bd and whether the UI supports it.
 *
 * @param {{ cwd?: string }} [options]
 * @returns {Promise<{ bd_version: string, bd_minimum: string, bd_supported: boolean } | { message: string }>}
 */
export async function getBdCapabilities(options = {}) {
  const { code, stdout, stderr } = await runBd(['version'], options);
  if (code !== 0) {
    return { message: stderr || 'bd version failed' };
  }
  const bd_version = stdout.match(/bd version v?(\d\S*)/)?.[1] || '';
  return {
    bd_version,
    bd_minimum: BD_MINIMUM,
    bd_supported:
      bd_version.localeCompare(BD_MINIMUM, 'en', { numeric: true }) >= 0
  };
}

/**
 * Run bd, and run it again while another process has the database locked. Such
 * a call failed before it read or wrote anything.
 *
 * @param {string[]} args
 * @param {{ cwd?: string, env?: Record<string, string | undefined>, timeout_ms?: number }} options
 */
async function runBdWithRetry(args, options) {
  let result = await runBdUnlocked(args, options);
  for (const delay of LOCK_RETRY_MS) {
    if (result.code === 0 || !DATABASE_LOCKED.test(result.stderr)) {
      break;
    }
    log('database locked, next try in %d ms', delay);
    await new Promise((resolve) => setTimeout(resolve, delay));
    result = await runBdUnlocked(args, options);
  }
  return result;
}

/**
 * Run the `bd` CLI with provided arguments without queueing.
 *
 * @param {string[]} args
 * @param {{ cwd?: string, env?: Record<string, string | undefined>, timeout_ms?: number }} [options]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
async function runBdUnlocked(args, options = {}) {
  const install = getBdInstall();
  if (!install) {
    return { code: 127, stdout: '', stderr: BD_NOT_FOUND };
  }
  const bd = install.command;

  // Set BEADS_DB only when the workspace has a local SQLite DB.
  // Do not force BEADS_DB from global fallback paths; this can override
  // backend autodetection in non-SQLite workspaces (for example Dolt).
  const db_path = resolveDbPath({
    cwd: options.cwd || process.cwd(),
    env: options.env || process.env
  });
  const env_with_db = { ...(options.env || process.env) };
  if (db_path.source === 'nearest' && db_path.exists) {
    env_with_db.BEADS_DB = db_path.path;
  }

  const cwd = options.cwd || process.cwd();
  const spawn_opts = {
    cwd,
    env: env_with_db,
    shell: false,
    windowsHide: true
  };

  const known_args = isRead(args)
    ? await dropUnknownFlags(args, install)
    : args;
  const final_args = [...bd.args, ...buildBdArgs(known_args)];

  /** @type {ChildProcess} */
  let child;
  try {
    child = spawn(bd.command, final_args, spawn_opts);
  } catch (err) {
    return startFailure(bd, cwd, err);
  }

  return new Promise((resolve) => {
    /** @type {string[]} */
    const out_chunks = [];
    /** @type {string[]} */
    const err_chunks = [];

    if (child.stdout) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        out_chunks.push(String(chunk));
      });
    }
    if (child.stderr) {
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        err_chunks.push(String(chunk));
      });
    }

    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    let timed_out = false;
    if (options.timeout_ms && options.timeout_ms > 0) {
      timer = setTimeout(() => {
        timed_out = true;
        child.kill('SIGKILL');
      }, options.timeout_ms);
      timer.unref?.();
    }

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve(startFailure(bd, cwd, err));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      // An unknown flag makes bd print its whole usage text after the error.
      let stderr = err_chunks.join('').replace(/^Usage:\n[^]*/m, '');
      if (code === null) {
        const reason = timed_out
          ? `took longer than ${Number(options.timeout_ms) / 1000} seconds and was stopped`
          : `was stopped by ${signal}`;
        stderr = `bd ${reason}.${stderr && `\n${stderr}`}`;
      }
      const exit_code = code ?? BD_STOPPED;
      if (exit_code !== 0) {
        // Mirror the logging runBdJson already does so non-JSON callers
        // (mutation handlers) leave a debug trace on failure.
        log(
          'bd exited with code %d (args=%o) stderr=%s',
          exit_code,
          final_args,
          stderr
        );
      }
      resolve({ code: exit_code, stdout: out_chunks.join(''), stderr });
    });
  });
}

/**
 * The result of a bd call for which no process could be started.
 *
 * @param {BdCommand} bd
 * @param {string} cwd
 * @param {unknown} err
 */
function startFailure(bd, cwd, err) {
  log('spawn error running %s %o', bd.command, err);
  const stderr = fs.existsSync(cwd)
    ? `bd could not be started: ${/** @type {Error} */ (err).message}`
    : `The workspace folder ${cwd} does not exist.`;
  return { code: 127, stdout: '', stderr };
}

/**
 * @param {string[]} args
 */
function isRead(args) {
  const [command, subcommand] = args;
  return (
    READ_COMMANDS.includes(command) ||
    READ_COMMANDS.includes(`${command} ${subcommand}`) ||
    (command === 'comments' && subcommand !== 'add')
  );
}

/**
 * Remove the optional flags that the installed bd does not list in its help.
 *
 * @param {string[]} args
 * @param {BdInstall} install
 */
async function dropUnknownFlags(args, install) {
  if (!args.some((arg) => OPTIONAL_FLAGS.includes(arg))) {
    return args;
  }
  const command = args[0];
  let help = install.help.get(command);
  if (help === undefined) {
    const result = await runBdUnlocked([command, '--help']);
    if (result.code !== 0) {
      return args;
    }
    help = result.stdout;
    install.help.set(command, help);
  }
  const known = help;
  return args.filter(
    (arg) => !OPTIONAL_FLAGS.includes(arg) || known.includes(arg.split('=')[0])
  );
}

/**
 * Build final bd CLI arguments.
 * Reads run with `--readonly`: `bd show` otherwise changes the issue that a bd
 * command without an id applies to.
 * bdui defaults to sandbox mode to avoid sync/autopush overhead on interactive
 * UI requests. Set `BDUI_BD_SANDBOX=0` (or "false") to opt out.
 *
 * @param {string[]} args
 * @returns {string[]}
 */
function buildBdArgs(args) {
  const raw_sandbox = String(process.env.BDUI_BD_SANDBOX || '').toLowerCase();
  const sandbox_disabled = raw_sandbox === '0' || raw_sandbox === 'false';
  const final_args = isRead(args) ? ['--readonly', ...args] : args.slice();
  if (!sandbox_disabled && !args.includes('--sandbox')) {
    final_args.unshift('--sandbox');
  }
  return final_args;
}

/**
 * Serialize `bd` invocations.
 * Dolt embedded mode can crash when multiple `bd` processes run concurrently
 * against the same workspace.
 *
 * Interactive work is dequeued before watcher-driven list refreshes. A bounded
 * burst prevents background refreshes from starving under sustained activity.
 *
 * @template T
 * @param {() => Promise<T>} operation
 * @param {BdPriority} [priority]
 * @returns {Promise<T>}
 */
function withBdRunQueue(operation, priority = 'interactive') {
  return new Promise((resolve, reject) => {
    const queue =
      priority === 'background' ? bd_queue_background : bd_queue_interactive;
    queue.push({ operation, resolve, reject });
    void pumpBdQueue();
  });
}

/** Drain queued bd operations one at a time. */
async function pumpBdQueue() {
  if (bd_queue_running) {
    return;
  }
  bd_queue_running = true;
  try {
    for (;;) {
      const task = nextBdQueueTask();
      if (!task) {
        break;
      }
      try {
        task.resolve(await task.operation());
      } catch (err) {
        task.reject(err);
      }
    }
  } finally {
    bd_queue_running = false;
  }
}

/**
 * Select the next task while keeping background work bounded.
 *
 * @returns {BdQueueTask | undefined}
 */
function nextBdQueueTask() {
  if (bd_queue_interactive.length === 0) {
    bd_queue_interactive_burst = 0;
    return bd_queue_background.shift();
  }
  if (bd_queue_background.length === 0) {
    bd_queue_interactive_burst = 0;
    return bd_queue_interactive.shift();
  }
  if (bd_queue_interactive_burst >= BD_INTERACTIVE_BURST_LIMIT) {
    bd_queue_interactive_burst = 0;
    return bd_queue_background.shift();
  }
  bd_queue_interactive_burst += 1;
  return bd_queue_interactive.shift();
}

/**
 * Run `bd` and parse JSON from stdout if exit code is 0.
 *
 * @param {string[]} args - Must include flags that cause JSON to be printed (e.g., `--json`).
 * @param {{ cwd?: string, env?: Record<string, string | undefined>, timeout_ms?: number, priority?: BdPriority }} [options]
 * @returns {Promise<{ code: number, stdoutJson?: unknown, stderr?: string }>}
 */
export async function runBdJson(args, options = {}) {
  const result = await runBd(args, options);
  if (result.code !== 0) {
    // Non-zero exits are logged centrally in runBdUnlocked's child.on('close').
    return { code: result.code, stderr: result.stderr };
  }
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(result.stdout || 'null');
  } catch (err) {
    log('bd returned invalid JSON (args=%o): %o', args, err);
    return { code: 0, stderr: 'Invalid JSON from bd' };
  }
  return { code: 0, stdoutJson: parsed };
}
