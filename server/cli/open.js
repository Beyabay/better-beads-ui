import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { APP_NAME } from '../config.js';

/**
 * Compute a platform-specific command to open a URL in the default browser.
 *
 * @param {string} url
 * @param {string} platform
 * @returns {{ cmd: string, args: string[] }}
 */
export function computeOpenCommand(url, platform) {
  if (platform === 'darwin') {
    return { cmd: 'open', args: [url] };
  }
  if (platform === 'win32') {
    // Use `start` via cmd.exe to open URLs. Windows looks for a bare name in
    // the current folder first, which may hold a cmd.exe of somebody else.
    const system_root = process.env.SystemRoot || 'C:\\Windows';
    const cmd = path.win32.join(system_root, 'System32', 'cmd.exe');
    return { cmd, args: ['/c', 'start', '', url] };
  }
  // Assume Linux/other Unix with xdg-open
  return { cmd: 'xdg-open', args: [url] };
}

/**
 * Open the given URL in the default browser. Best-effort; resolves true on spawn success.
 *
 * @param {string} url
 * @returns {Promise<boolean>}
 */
export async function openUrl(url) {
  const { cmd, args } = computeOpenCommand(url, process.platform);
  try {
    const child = spawn(cmd, args, {
      stdio: 'ignore',
      detached: false
    });
    // If spawn succeeded and pid is present, consider it a success
    return typeof child.pid === 'number' && child.pid > 0;
  } catch {
    return false;
  }
}

/**
 * Check that the server at the URL is this app and runs in this process.
 *
 * @param {string} base_url
 * @param {number} pid
 * @returns {Promise<boolean>}
 */
export async function isServerProcess(base_url, pid) {
  const health = await getJson(new URL('/healthz', base_url));
  return health?.name === APP_NAME && health.pid === pid;
}

/**
 * Fetch the list of workspaces from the running server.
 *
 * @param {string} base_url - Server base URL (e.g., "http://127.0.0.1:3000")
 * @returns {Promise<Array<{ path: string, database: string }>>}
 */
export async function fetchWorkspacesFromServer(base_url) {
  const result = await getJson(new URL('/api/workspaces', base_url));
  return Array.isArray(result?.workspaces) ? result.workspaces : [];
}

/**
 * @param {URL} url
 * @returns {Promise<any>} Null without an answer in JSON within two seconds.
 */
function getJson(url) {
  return new Promise((resolve) => {
    const giveUp = () => resolve(null);
    const options = { signal: AbortSignal.timeout(2000) };
    const req = http.get(url, options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('error', giveUp);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          giveUp();
        }
      });
    });
    req.on('error', giveUp);
  });
}

/**
 * Register a workspace with the running server.
 * Makes a POST request to /api/register-workspace.
 *
 * @param {string} base_url - Server base URL (e.g., "http://127.0.0.1:3000")
 * @param {{ path: string, database: string }} workspace
 * @returns {Promise<boolean>} True if registration succeeded
 */
export async function registerWorkspaceWithServer(base_url, workspace) {
  return new Promise((resolve) => {
    const url = new URL('/api/register-workspace', base_url);
    const body = JSON.stringify(workspace);
    const req = http.request(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        }
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.setTimeout(2000, () => {
      try {
        req.destroy();
      } catch {
        void 0;
      }
      resolve(false);
    });
    req.write(body);
    req.end();
  });
}
