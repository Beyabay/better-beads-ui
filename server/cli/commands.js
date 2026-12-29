import { getConfig, getServerUrl } from '../config.js';
import { resolveWorkspaceDatabase } from '../db.js';
import {
  detectListeningPort,
  findAvailablePort,
  getLogFilePath,
  isProcessRunning,
  printServerUrl,
  readLog,
  readPidFile,
  readServerAddress,
  removePidFile,
  startDaemon,
  terminateProcess
} from './daemon.js';
import {
  fetchWorkspacesFromServer,
  isServerProcess,
  openUrl,
  registerWorkspaceWithServer
} from './open.js';

const STARTUP_LIMIT_MS = 10000;
const STARTUP_CHECK_MS = 50;
const REGISTER_RETRY_ATTEMPTS = 5;
const REGISTER_RETRY_DELAY_MS = 150;

/**
 * Handle `start` command. Idempotent when already running.
 * - Spawns a detached server process, writes PID file, returns 0.
 * - If already running (see findRunningServer), prints URL and returns 0.
 *
 * @param {{ open?: boolean, is_debug?: boolean, host?: string, port?: number }} [options]
 * @returns {Promise<number>} Exit code (0 on success)
 */
export async function handleStart(options) {
  // Default: do not open a browser unless explicitly requested via `open: true`.
  const should_open = options?.open === true;
  const cwd = process.cwd();

  // Set env vars early so getConfig() reflects CLI overrides in ALL branches,
  // including the "already running" path that registers workspaces via HTTP.
  if (options?.host) {
    process.env.HOST = options.host;
  }
  if (options?.port) {
    process.env.PORT = String(options.port);
  }

  const running = await findRunningServer();
  if (running) {
    // Server is already running - register this workspace dynamically
    const { url } = running;
    const registered = await registerCurrentWorkspace(url, cwd);
    if (registered) {
      console.log('Workspace registered: %s', cwd);
    }
    console.warn('Server is already running.');
    console.log('Better Beads UI is running on %s', url);
    if (should_open) {
      await openUrl(url);
    }
    return 0;
  }

  const { port: config_port, host: config_host, url: config_url } = getConfig();

  // When the user did not pass an explicit --port, check whether the default
  // port is already in use. If something is already listening, try to register
  // with it first — it may be an existing bdui instance we can reuse.
  // Only auto-increment to the next port if registration fails.
  let effective_port = options?.port;
  if (!effective_port) {
    const available = await findAvailablePort(config_port, config_host);
    if (available === null) {
      console.error(
        'No available port found (tried %d–%d).',
        config_port,
        config_port + 9
      );
      return 1;
    }
    if (available !== config_port) {
      // Default port is busy — try to register with whatever is there.
      const registered = await registerCurrentWorkspace(config_url, cwd);
      if (registered) {
        console.log('Workspace registered with existing server: %s', cwd);
        console.log('Better Beads UI is running on %s', config_url);
        if (should_open) {
          await openUrl(config_url);
        }
        return 0;
      }
      // Not a bdui instance — auto-increment to the next available port.
      console.log('Port %d in use, using %d instead.', config_port, available);
      effective_port = available;
    }
  }

  // Set PORT env so getConfig() returns the correct URL for registration
  if (effective_port) {
    process.env.PORT = String(effective_port);
  }
  const { url } = getConfig();
  const old_log = readLog();

  const started = startDaemon({
    is_debug: options?.is_debug,
    host: options?.host,
    port: effective_port
  });
  if (started && started.pid > 0) {
    if (!(await waitUntilStarted(url, started.pid))) {
      removePidFile();

      // If another server is already running at the configured URL, register this
      // workspace there so it appears in the picker instead of silently missing.
      const registered = await registerCurrentWorkspaceWithRetry(url, cwd);
      if (registered) {
        console.warn(
          'Daemon exited early; registered workspace with existing server: %s',
          cwd
        );
        console.log('Better Beads UI is running on %s', url);
        return 0;
      }
      const reason = readLog().slice(old_log.length).trim();
      console.error(reason || 'The server stopped without a message.');
      console.error('Log file: %s', getLogFilePath());
      return 1;
    }

    // Register against the currently reachable server to ensure this workspace
    // appears in the picker even when startup races with other daemons.
    void registerCurrentWorkspaceWithRetry(url, cwd);

    printServerUrl();
    // Auto-open the browser once for a fresh daemon start
    if (should_open) {
      // Best-effort open; ignore result
      await openUrl(url);
    }
    return 0;
  }

  return 1;
}

/**
 * The process and address that an earlier start saved, while that process
 * runs. The address is a guess when only the process id is known.
 *
 * @returns {{ pid: number, host: string, port: number, url: string } | null}
 */
function readSavedServer() {
  const pid = readPidFile();
  if (!pid || !isProcessRunning(pid)) {
    return null;
  }
  const address = readServerAddress();
  const config = getConfig();
  const host = address?.host ?? config.host;
  const port = address?.port ?? detectListeningPort(pid) ?? config.port;
  return { pid, host, port, url: getServerUrl(host, port) };
}

/**
 * The server that an earlier start left running. Its process id may belong to
 * another program by now, so the server has to confirm it.
 */
async function findRunningServer() {
  const saved = readSavedServer();
  return saved && (await isServerProcess(saved.url, saved.pid)) ? saved : null;
}

/**
 * Wait until a new server answers.
 *
 * @param {string} url
 * @param {number} pid
 * @returns {Promise<boolean>} False when the process ended instead.
 */
async function waitUntilStarted(url, pid) {
  const deadline = Date.now() + STARTUP_LIMIT_MS;
  while (isProcessRunning(pid) && Date.now() < deadline) {
    if (await isServerProcess(url, pid)) {
      return true;
    }
    await sleep(STARTUP_CHECK_MS);
  }
  return isProcessRunning(pid);
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve();
    }, ms);
  });
}

/**
 * @param {string} url
 * @param {string} cwd
 * @returns {Promise<boolean>}
 */
async function registerCurrentWorkspace(url, cwd) {
  const workspace_database = resolveWorkspaceDatabase({ cwd });
  if (
    workspace_database.source === 'home-default' ||
    !workspace_database.exists
  ) {
    return false;
  }

  return registerWorkspaceWithServer(url, {
    path: cwd,
    database: workspace_database.path
  });
}

/**
 * @param {string} url
 * @param {string} cwd
 * @returns {Promise<boolean>}
 */
async function registerCurrentWorkspaceWithRetry(url, cwd) {
  for (let i = 0; i < REGISTER_RETRY_ATTEMPTS; i++) {
    const registered = await registerCurrentWorkspace(url, cwd);
    if (registered) {
      return true;
    }
    if (i < REGISTER_RETRY_ATTEMPTS - 1) {
      await sleep(REGISTER_RETRY_DELAY_MS);
    }
  }
  return false;
}

/**
 * Handle `stop` command.
 * - Sends SIGTERM and waits for exit (with SIGKILL fallback), removes PID file.
 * - Returns 2 if not running, or when the process is not our server.
 *
 * @returns {Promise<number>} Exit code
 */
export async function handleStop() {
  const saved = readSavedServer();
  if (!saved) {
    removePidFile();
    return 2;
  }
  const { pid, url } = saved;
  if (!(await isServerProcess(url, pid))) {
    console.error(
      'Process %d was not stopped: it does not answer as Better Beads UI on %s.',
      pid,
      url
    );
    return 2;
  }

  const terminated = await terminateProcess(pid, 5000);
  if (terminated) {
    removePidFile();
    return 0;
  }

  // Not terminated within timeout
  return 1;
}

/**
 * Handle `restart` command: stop (ignore not-running) then start.
 * Accepts the same options as `handleStart` and passes them through,
 * so restart only opens a browser when `open` is explicitly true.
 *
 * The new server keeps the host and port of the running one unless the user
 * passes others.
 *
 * @param {{ open?: boolean, host?: string, port?: number }} [options]
 * @returns {Promise<number>}
 */
export async function handleRestart(options) {
  // Capture state from the running server before stopping it.
  const running = await findRunningServer();
  const saved_workspaces = running
    ? await fetchWorkspacesFromServer(running.url)
    : [];

  const stop_code = await handleStop();
  // 0 = stopped, 2 = not running; both are acceptable to proceed
  if (stop_code !== 0 && stop_code !== 2) {
    return 1;
  }

  const start_code = await handleStart({
    ...options,
    host: options?.host ?? running?.host,
    port: options?.port ?? running?.port
  });
  if (start_code !== 0) {
    return 1;
  }

  // Re-register workspaces from the previous server.
  if (saved_workspaces.length > 0) {
    const { url } = getConfig();
    for (const ws of saved_workspaces) {
      if (ws.path && ws.database) {
        await registerWorkspaceWithServer(url, {
          path: ws.path,
          database: ws.database
        });
      }
    }
  }

  return 0;
}
