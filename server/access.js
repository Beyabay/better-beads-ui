import net from 'node:net';

/** Domains a website on the internet cannot point at this machine. */
const LOCAL_SUFFIXES = ['.localhost', '.local', '.ts.net'];

/**
 * Check that a request was addressed to this server by a name we trust. A
 * website that rebinds its own domain to 127.0.0.1 sends that domain as Host.
 *
 * @param {string | undefined} host_header
 * @param {string} [configured_host] - The host the server was told to bind to.
 * @returns {string | null} Why the request is refused, or null when it is fine.
 */
export function refuseHost(host_header, configured_host) {
  const host = hostName(host_header || '');
  const allowed = allowedHosts();
  if (
    allowed.includes('*') ||
    (host.length > 0 &&
      (host === 'localhost' ||
        net.isIP(host) !== 0 ||
        LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix)) ||
        host === hostName(configured_host || '') ||
        allowed.includes(host)))
  ) {
    return null;
  }
  return `The host "${host}" is not allowed; add it to the environment variable BDUI_ALLOWED_HOSTS to use the UI under this name.`;
}

/**
 * Check that a WebSocket was opened by a page this server delivered. Browsers
 * let any website open a WebSocket to localhost, but always send its Origin.
 * Behind a reverse proxy the Host may be another one, or lack the port, so a
 * page under a name in BDUI_ALLOWED_HOSTS is fine too.
 *
 * @param {string | undefined} origin - Absent for clients that are no browser.
 * @param {string | undefined} host_header
 * @returns {string | null} Why the request is refused, or null when it is fine.
 */
export function refuseOrigin(origin, host_header) {
  if (origin === undefined) {
    return null;
  }
  try {
    const page = new URL(origin);
    // The same scheme on both sides drops the default port from both.
    if (
      allowedHosts().includes(hostName(page.host)) ||
      page.host === new URL(`${page.protocol}//${host_header}`).host
    ) {
      return null;
    }
  } catch {
    // An opaque origin such as "null" is never ours.
  }
  return `The website "${origin}" is not allowed to connect to this server.`;
}

/**
 * @returns {string[]} The names in BDUI_ALLOWED_HOSTS.
 */
function allowedHosts() {
  return (process.env.BDUI_ALLOWED_HOSTS || '')
    .split(',')
    .map((name) => hostName(name.trim()))
    .filter((name) => name.length > 0);
}

/**
 * @param {string} host - A name or address, with or without a port.
 * @returns {string} Lower case, without port and IPv6 brackets.
 */
function hostName(host) {
  if (net.isIPv6(host)) {
    return host.toLowerCase();
  }
  return host
    .toLowerCase()
    .replace(/:\d*$/, '')
    .replace(/^\[(.*)\]$/, '$1');
}
