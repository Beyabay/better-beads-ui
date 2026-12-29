import { once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { createApp } from './app.js';
import { getConfig } from './config.js';

/**
 * Narrow to function type for basic checks.
 *
 * @param {unknown} value
 * @returns {value is Function}
 */
function isFunction(value) {
  return typeof value === 'function';
}

describe('server app wiring (no listen)', () => {
  test('createApp returns an express-like app', () => {
    const config = getConfig();
    const app = createApp(config);
    expect(isFunction(app.get)).toBe(true);
    expect(isFunction(app.use)).toBe(true);
  });

  test('index.html exists in configured app_dir', () => {
    const config = getConfig();
    const index_path = path.join(config.app_dir, 'index.html');
    expect(fs.existsSync(index_path)).toBe(true);
  });
});

describe('server app responses', () => {
  /**
   * @param {string} pathname
   */
  async function request(pathname) {
    const server = createServer(createApp(getConfig())).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = /** @type {import('node:net').AddressInfo} */ (
      server.address()
    );
    const res = await fetch(`http://127.0.0.1:${port}${pathname}`);
    const body = await res.text();
    server.close();
    server.closeAllConnections();
    return { headers: res.headers, body };
  }

  test('names the app and its process in the health check', async () => {
    const { body } = await request('/healthz');

    expect(JSON.parse(body)).toEqual({
      ok: true,
      name: 'better-beads-ui',
      pid: process.pid
    });
  });

  test('forbids other websites to show the page in a frame', async () => {
    const { headers } = await request('/');

    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('content-security-policy')).toBe(
      "frame-ancestors 'none'"
    );
  });
});
