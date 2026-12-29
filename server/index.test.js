/**
 * @import { ChildProcess } from 'node:child_process'
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { WebSocket } from 'ws';

const SERVER_URL = new URL('./index.js', import.meta.url).href;

/** @type {string} */
let folder;
/** @type {ChildProcess | undefined} */
let child;

/**
 * Run the server in a process that turns a line on stdin into that signal:
 * Windows cannot send one to another process.
 *
 * @param {string} port
 */
function startServer(port) {
  child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `process.stdin.on('data', (name) => process.emit(String(name))).unref();
       await import(${JSON.stringify(SERVER_URL)});`
    ],
    {
      cwd: folder,
      env: {
        ...process.env,
        PORT: port,
        HOST: '127.0.0.1',
        // The registry folder exists, so the server watches it.
        BEADS_REGISTRY_DIR: folder
      },
      stdio: ['pipe', 'pipe', 'pipe']
    }
  );
  return child;
}

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-index-'));
});

afterEach(async () => {
  if (child && child.exitCode === null && child.kill('SIGKILL')) {
    await once(child, 'exit');
  }
  fs.rmSync(folder, { recursive: true, force: true });
});

/** @returns {Promise<number>} A port that is free at this moment. */
async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (
    probe.address()
  );
  probe.close();
  await once(probe, 'close');
  return port;
}

describe('server process', () => {
  test.each(['SIGINT', 'SIGTERM'])(
    'disconnects its clients and exits on %s',
    async (signal) => {
      const port = await freePort();
      const server = startServer(String(port));
      await once(/** @type {any} */ (server.stdout), 'data');
      const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      await once(client, 'open');
      const disconnected = once(client, 'close');

      server.stdin?.write(signal);
      const [code] = await once(server, 'exit');
      await disconnected;

      expect(code).toBe(0);
    }
  );

  test('exits with the reason when its port is taken', async () => {
    const other = createServer().listen(0, '127.0.0.1');
    await once(other, 'listening');
    const { port } = /** @type {import('node:net').AddressInfo} */ (
      other.address()
    );
    const server = startServer(String(port));
    let stderr = '';
    server.stderr?.on('data', (chunk) => {
      stderr += chunk;
    });

    const [code] = await once(server, 'exit');
    other.close();

    expect(code).toBe(1);
    expect(stderr).toContain('EADDRINUSE');
  });
});
