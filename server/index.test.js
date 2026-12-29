/**
 * @import { ChildProcess } from 'node:child_process'
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import { freePort } from '../test/free-port.js';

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

describe('server process', () => {
  test('offers a workspace that is created after the start', async () => {
    const port = await freePort();
    const server = startServer(String(port));
    await once(/** @type {any} */ (server.stdout), 'data');
    const readWorkspaces = async () => {
      const res = await fetch(`http://127.0.0.1:${port}/api/workspaces`);
      const { workspaces } = await res.json();
      return workspaces.map((/** @type {{ path: string }} */ w) => w.path);
    };
    const before = await readWorkspaces();

    fs.mkdirSync(path.join(folder, '.beads'));
    fs.writeFileSync(path.join(folder, '.beads', 'metadata.json'), '{}');

    expect(before).toEqual([]);
    await vi.waitFor(
      async () => expect(await readWorkspaces()).toEqual([folder]),
      { timeout: 4000, interval: 200 }
    );
  });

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
    expect(stderr).toMatch(/^The server could not start: .*EADDRINUSE.*\n$/);
  });
});
