import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** How the server names itself to the CLI. */
export const APP_NAME = 'better-beads-ui';

/**
 * Resolve runtime configuration for the server.
 * Notes:
 * - `app_dir` is resolved relative to the installed package location.
 * - `root_dir` represents the directory where the process was invoked
 * (i.e., the current working directory) so DB resolution follows the
 * caller's context rather than the install location.
 *
 * @returns {{ host: string, port: number, app_dir: string, root_dir: string, url: string }}
 */
export function getConfig() {
  const this_file = fileURLToPath(new URL(import.meta.url));
  const server_dir = path.dirname(this_file);
  const package_root = path.resolve(server_dir, '..');
  // Always reflect the directory from which the process was started
  const root_dir = process.cwd();

  let port_value = Number.parseInt(process.env.PORT || '', 10);
  if (!Number.isFinite(port_value)) {
    port_value = 3000;
  }

  const host_env = process.env.HOST;
  const host_value = host_env && host_env.length > 0 ? host_env : '127.0.0.1';

  return {
    host: host_value,
    port: port_value,
    app_dir: path.resolve(package_root, 'app'),
    root_dir,
    url: getServerUrl(host_value, port_value)
  };
}

/**
 * A URL that can be opened in a browser: a server bound to every address is
 * reached on localhost.
 *
 * @param {string} host
 * @param {number} port
 */
export function getServerUrl(host, port) {
  return `http://${urlHost(host)}:${port}`;
}

/**
 * @param {string} host
 */
function urlHost(host) {
  if (host === '0.0.0.0') {
    return '127.0.0.1';
  }
  if (host === '::') {
    return '[::1]';
  }
  return net.isIPv6(host) ? `[${host}]` : host;
}
