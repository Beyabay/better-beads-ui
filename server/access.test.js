import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from './app.js';
import { getConfig } from './config.js';
import { attachWsServer } from './ws.js';

/** @type {Array<() => void>} */
const cleanups = [];

/**
 * @param {string} [host] - The configured HOST.
 * @returns {Promise<number>} The port of a running server.
 */
async function startServer(host = '127.0.0.1') {
  const server = createServer(createApp({ ...getConfig(), host }));
  const { wss } = attachWsServer(server, { host });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(() => {
    wss.close();
    server.close();
    server.closeAllConnections();
  });
  return /** @type {import('node:net').AddressInfo} */ (server.address()).port;
}

/**
 * @param {number} port
 * @param {string} host - The Host header.
 * @returns {Promise<{ status: number | undefined, body: string }>}
 */
async function httpGet(port, host) {
  const req = get({
    host: '127.0.0.1',
    port,
    path: '/healthz',
    headers: { Host: host }
  });
  const [res] = await once(req, 'response');
  let body = '';
  for await (const chunk of res) {
    body += chunk;
  }
  return { status: res.statusCode, body };
}

/**
 * @param {number} port
 * @param {Record<string, string>} headers
 * @returns {Promise<number | undefined>} 101 when the socket opens, or the refused status.
 */
async function wsStatus(port, headers) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
  cleanups.push(() => ws.terminate());
  return new Promise((resolve, reject) => {
    ws.on('open', () => resolve(101));
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.on('error', reject);
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
});

describe('HTTP host check', () => {
  test.each([
    'localhost:3000',
    'LOCALHOST',
    '127.0.0.1:3000',
    '192.168.1.20:3000',
    '[::1]:3000',
    'beads.localhost',
    'mac-mini.local:3000',
    'x.tail123.ts.net'
  ])('serves the host %s', async (host) => {
    const port = await startServer();

    const res = await httpGet(port, host);

    expect(res.status).toBe(200);
  });

  test.each([
    'evil.example',
    'localhost.evil.example',
    'evilts.net',
    '127.0.0.1.evil.example:3000',
    'localhost@evil.example'
  ])('refuses the host %s', async (host) => {
    const port = await startServer();

    const res = await httpGet(port, host);

    expect(res.status).toBe(403);
  });

  test('names the host and the variable in the refusal', async () => {
    const port = await startServer();

    const res = await httpGet(port, 'board.example:3000');

    expect(res.body).toContain('board.example');
    expect(res.body).toContain('BDUI_ALLOWED_HOSTS');
  });

  test('serves the configured host', async () => {
    const port = await startServer('workstation');

    const res = await httpGet(port, 'workstation:3000');

    expect(res.status).toBe(200);
  });

  test('serves the hosts listed in BDUI_ALLOWED_HOSTS', async () => {
    vi.stubEnv('BDUI_ALLOWED_HOSTS', 'one.example, Board.example');
    const port = await startServer();

    const listed = await httpGet(port, 'board.example:3000');
    const other = await httpGet(port, 'two.example');

    expect(listed.status).toBe(200);
    expect(other.status).toBe(403);
  });

  test('serves every host when BDUI_ALLOWED_HOSTS is *', async () => {
    vi.stubEnv('BDUI_ALLOWED_HOSTS', '*');
    const port = await startServer();

    const res = await httpGet(port, 'anything.example');

    expect(res.status).toBe(200);
  });
});

describe('WebSocket origin check', () => {
  test('accepts a client without an origin', async () => {
    const port = await startServer();

    const status = await wsStatus(port, {});

    expect(status).toBe(101);
  });

  test('accepts the page it served', async () => {
    const port = await startServer();

    const status = await wsStatus(port, {
      Origin: `http://127.0.0.1:${port}`
    });

    expect(status).toBe(101);
  });

  test('accepts a page served through an https proxy', async () => {
    const port = await startServer();

    const status = await wsStatus(port, {
      Host: 'x.tail123.ts.net',
      Origin: 'https://x.tail123.ts.net'
    });

    expect(status).toBe(101);
  });

  test.each(['https://evil.example', 'http://127.0.0.1:1', 'null'])(
    'refuses the origin %s',
    async (origin) => {
      const port = await startServer();

      const status = await wsStatus(port, { Origin: origin });

      expect(status).toBe(403);
    }
  );

  test('refuses another website when every host is allowed', async () => {
    vi.stubEnv('BDUI_ALLOWED_HOSTS', '*');
    const port = await startServer();

    const status = await wsStatus(port, { Origin: 'https://evil.example' });

    expect(status).toBe(403);
  });

  test.each([
    ['its own address as host', '127.0.0.1:3000', 'https://board.example'],
    ['the host without its port', 'board.example', 'http://board.example:8080']
  ])('accepts a listed name when a proxy sends %s', async (_, host, origin) => {
    vi.stubEnv('BDUI_ALLOWED_HOSTS', 'Board.example');
    const port = await startServer();

    const status = await wsStatus(port, { Host: host, Origin: origin });

    expect(status).toBe(101);
  });

  test.each([
    'https://evil.example',
    'https://board.example.evil.example',
    'https://board.example@evil.example',
    'file://',
    'null'
  ])('refuses the origin %s next to a listed name', async (origin) => {
    vi.stubEnv('BDUI_ALLOWED_HOSTS', 'board.example,');
    const port = await startServer();

    const status = await wsStatus(port, { Origin: origin });

    expect(status).toBe(403);
  });

  test('refuses a rebound host with a matching origin', async () => {
    const port = await startServer();

    const status = await wsStatus(port, {
      Host: 'evil.example',
      Origin: 'http://evil.example'
    });

    expect(status).toBe(403);
  });
});
