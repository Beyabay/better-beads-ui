/**
 * @import { SpawnOptions } from 'node:child_process'
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig } from '../config.js';
import { resolveWorkspaceDatabase } from '../db.js';

/**
 * Resolve the runtime directory used for PID and log files.
 * Prefers `BDUI_RUNTIME_DIR`, then `$XDG_RUNTIME_DIR/better-beads-ui`,
 * and finally a folder of this user in `os.tmpdir()`.
 *
 * @returns {string}
 */
export function getRuntimeDir() {
  const override_dir = process.env.BDUI_RUNTIME_DIR;
  if (override_dir && override_dir.length > 0) {
    return ensureDir(override_dir);
  }

  const xdg_dir = process.env.XDG_RUNTIME_DIR;
  if (xdg_dir && xdg_dir.length > 0) {
    return ensureDir(path.join(xdg_dir, 'better-beads-ui'));
  }

  // On Linux every user shares `/tmp`.
  const name = process.getuid
    ? `better-beads-ui-${process.getuid()}`
    : 'better-beads-ui';
  const dir = ensureDir(path.join(os.tmpdir(), name));
  assertPrivateDir(dir);
  return dir;
}

/**
 * Another user who made the folder first could place links in it that send our
 * writes to other files.
 *
 * @param {string} dir_path
 */
function assertPrivateDir(dir_path) {
  if (!process.getuid) {
    return;
  }
  const stat = fs.lstatSync(dir_path);
  if (
    !stat.isDirectory() ||
    stat.uid !== process.getuid() ||
    (stat.mode & 0o022) !== 0
  ) {
    throw new Error(
      `${dir_path} is not a private folder of this user. Set BDUI_RUNTIME_DIR to one that is.`
    );
  }
}

/**
 * Ensure a directory exists with safe permissions and return its path.
 *
 * @param {string} dir_path
 * @returns {string}
 */
function ensureDir(dir_path) {
  try {
    fs.mkdirSync(dir_path, { recursive: true, mode: 0o700 });
  } catch {
    // Best-effort; permission errors will surface on file ops later.
  }
  return dir_path;
}

/**
 * @returns {string}
 */
export function getPidFilePath() {
  const runtime_dir = getRuntimeDir();
  return path.join(runtime_dir, 'server.pid');
}

/**
 * @returns {string}
 */
export function getLogFilePath() {
  const runtime_dir = getRuntimeDir();
  return path.join(runtime_dir, 'daemon.log');
}

/**
 * @returns {string} Empty while there is no log.
 */
export function readLog() {
  try {
    return readOwnFile(getLogFilePath());
  } catch {
    return '';
  }
}

/**
 * Read a file that this user wrote. `BDUI_RUNTIME_DIR` may be a folder that
 * other users can write to.
 *
 * @param {string} file
 */
function readOwnFile(file) {
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0)
  );
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || (process.getuid && stat.uid !== process.getuid())) {
      throw new Error(`${file} is not a file of this user`);
    }
    return fs.readFileSync(fd, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * @returns {string}
 */
function getAddressFilePath() {
  return path.join(getRuntimeDir(), 'server.json');
}

/**
 * Remember where the server listens, for the commands that follow.
 *
 * @param {{ host: string, port: number }} address
 */
export function writeServerAddress({ host, port }) {
  try {
    fs.writeFileSync(getAddressFilePath(), JSON.stringify({ host, port }), {
      mode: 0o600
    });
  } catch {
    // Best effort, like the PID file.
  }
}

/**
 * @returns {{ host: string, port: number } | null}
 */
export function readServerAddress() {
  try {
    const { host, port } = JSON.parse(readOwnFile(getAddressFilePath()));
    return typeof host === 'string' &&
      /^[\w.:-]+$/.test(host) &&
      Number.isInteger(port) &&
      port > 0 &&
      port < 65536
      ? { host, port }
      : null;
  } catch {
    return null;
  }
}

/**
 * Read PID from the PID file if present.
 *
 * @returns {number | null}
 */
export function readPidFile() {
  const pid_file = getPidFilePath();
  try {
    const text = readOwnFile(pid_file);
    const pid_value = Number.parseInt(text.trim(), 10);
    if (Number.isFinite(pid_value) && pid_value > 0) {
      return pid_value;
    }
  } catch {
    // ignore missing or unreadable
  }
  return null;
}

/**
 * @param {number} pid
 */
export function writePidFile(pid) {
  const pid_file = getPidFilePath();
  try {
    fs.writeFileSync(pid_file, String(pid) + '\n', { encoding: 'utf8' });
  } catch {
    // ignore write errors; daemon still runs but management degrades
  }
}

export function removePidFile() {
  for (const file of [getPidFilePath(), getAddressFilePath()]) {
    fs.rmSync(file, { force: true });
  }
}

/**
 * Check whether a process is running.
 *
 * @param {number} pid
 * @returns {boolean}
 */
export function isProcessRunning(pid) {
  try {
    if (pid <= 0) {
      return false;
    }
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = /** @type {{ code?: string }} */ (err).code;
    if (code === 'ESRCH') {
      return false;
    }
    // EPERM or other errors imply the process likely exists but is not killable
    return true;
  }
}

/**
 * Compute the absolute path to the server entry file.
 *
 * @returns {string}
 */
export function getServerEntryPath() {
  const here = fileURLToPath(new URL(import.meta.url));
  const cli_dir = path.dirname(here);
  const server_entry = path.resolve(cli_dir, '..', 'index.js');
  return server_entry;
}

/**
 * Spawn the server as a detached daemon, redirecting stdio to the log file.
 * Writes the PID file and the address of the server upon success.
 *
 * @param {{ is_debug?: boolean, host?: string, port?: number }} [options]
 * @returns {{ pid: number } | null} Returns child PID on success; null on failure.
 */
export function startDaemon(options = {}) {
  const server_entry = getServerEntryPath();
  const log_file = getLogFilePath();

  // Open the log file for appending; reuse for both stdout and stderr
  /** @type {number} */
  let log_fd;
  try {
    log_fd = fs.openSync(log_file, 'a');
    if (options.is_debug) {
      console.debug('log file  ', log_file);
    }
  } catch {
    // If log cannot be opened, fallback to ignoring stdio
    log_fd = -1;
  }

  /** @type {Record<string, string | undefined>} */
  const spawn_env = { ...process.env };
  if (options.host) {
    spawn_env.HOST = options.host;
  }
  if (options.port) {
    spawn_env.PORT = String(options.port);
  }

  /** @type {SpawnOptions} */
  const opts = {
    cwd: process.cwd(),
    detached: true,
    env: spawn_env,
    stdio: log_fd >= 0 ? ['ignore', log_fd, log_fd] : 'ignore',
    windowsHide: true
  };

  try {
    const child = spawn(process.execPath, [server_entry], opts);
    // Detach fully from the parent
    child.unref();
    const child_pid = typeof child.pid === 'number' ? child.pid : -1;
    if (child_pid > 0) {
      if (options.is_debug) {
        console.debug('starting  ', child_pid);
      }
      writePidFile(child_pid);
      const { host, port } = getConfig();
      writeServerAddress({
        host: options.host ?? host,
        port: options.port ?? port
      });
      return { pid: child_pid };
    }
    return null;
  } catch (err) {
    console.error('start error', err);
    // Log startup error to log file for traceability
    try {
      const message =
        new Date().toISOString() + ' start error: ' + String(err) + '\n';
      fs.appendFileSync(log_file, message, 'utf8');
    } catch {
      // ignore
    }
    return null;
  }
}

/**
 * Send SIGTERM then (optionally) SIGKILL to stop a process and wait for exit.
 *
 * @param {number} pid
 * @param {number} timeout_ms
 * @returns {Promise<boolean>} Resolves true if the process is gone.
 */
export async function terminateProcess(pid, timeout_ms) {
  try {
    process.kill(pid, 'SIGTERM');
  } catch (err) {
    const code = /** @type {{ code?: string }} */ (err).code;
    if (code === 'ESRCH') {
      return true;
    }
    // On EPERM or others, continue to wait/poll
  }

  const start_time = Date.now();
  // Poll until process no longer exists or timeout
  while (Date.now() - start_time < timeout_ms) {
    if (!isProcessRunning(pid)) {
      return true;
    }
    await sleep(100);
  }

  // Fallback to SIGKILL
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // ignore
  }

  // Give a brief moment after SIGKILL
  await sleep(50);
  return !isProcessRunning(pid);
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
 * Detect the TCP port a process is listening on by inspecting OS state.
 * Returns the first LISTEN port found for the given PID, or null.
 *
 * @param {number} pid
 * @returns {number | null}
 */
export function detectListeningPort(pid) {
  if (process.platform === 'win32') {
    return null;
  }
  try {
    const output = execFileSync(
      'lsof',
      ['-iTCP', '-sTCP:LISTEN', '-a', '-p', String(pid), '-Fn', '-P'],
      { encoding: 'utf8', timeout: 3000 }
    );

    // lsof -Fn outputs lines like "n*:3000" or "n127.0.0.1:4000"
    for (const line of output.split('\n')) {
      if (line.startsWith('n')) {
        const colon_index = line.lastIndexOf(':');
        if (colon_index >= 0) {
          const port_value = Number.parseInt(line.slice(colon_index + 1), 10);
          if (Number.isFinite(port_value) && port_value > 0) {
            return port_value;
          }
        }
      }
    }
  } catch {
    // lsof not available or process gone — fall through
  }
  return null;
}

/**
 * Check whether a TCP port is available on the given host.
 *
 * @param {number} port
 * @param {string} host
 * @returns {Promise<boolean>}
 */
export function isPortAvailable(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, host, () => {
      server.close(() => resolve(true));
    });
  });
}

/**
 * Starting from `port`, find the first available port on `host`.
 * Tries up to `max_attempts` consecutive ports.
 *
 * @param {number} port
 * @param {string} host
 * @param {number} [max_attempts]
 * @returns {Promise<number | null>}
 */
export async function findAvailablePort(port, host, max_attempts = 10) {
  for (let i = 0; i < max_attempts; i++) {
    if (await isPortAvailable(port + i, host)) {
      return port + i;
    }
  }
  return null;
}

/**
 * Print the server URL derived from current config.
 */
export function printServerUrl() {
  // Resolve from the caller's working directory by default
  const resolved_db = resolveWorkspaceDatabase();
  console.log(
    `beads db   ${resolved_db.path} (${resolved_db.source}${resolved_db.exists ? '' : ', missing'})`
  );

  const { url } = getConfig();
  console.log(`Better Beads UI is running on ${url}`);
}
