/**
 * The first rows of a new tab do not wait for what it asks for after them.
 */
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { startWsServer } from '../test/ws-client.js';
import { clearCustomStatusesCache } from './statuses.js';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

/** @type {string[]} */
let commands = [];
/** @type {Awaited<ReturnType<typeof startWsServer>>} */
let server;

/** A bd that answers every read with an empty list. */
function fakeBd() {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough()
  });
  child.stdout.end('[]');
  child.stdout.on('end', () => child.emit('close', 0));
  return /** @type {any} */ (child);
}

beforeEach(async () => {
  commands = [];
  clearCustomStatusesCache();
  vi.stubEnv('BD_BIN', process.execPath);
  vi.stubEnv('BDUI_BD_SANDBOX', '0');
  vi.mocked(spawn).mockImplementation((_bin, args) => {
    const [command, flag] = args.filter((arg) => arg !== '--readonly');
    if (flag !== '--help') {
      commands.push(command);
    }
    return fakeBd();
  });
  server = await startWsServer({});
});

afterEach(async () => {
  await server.close();
  vi.unstubAllEnvs();
});

test('a list is read before the labels and the version asked for after it', async () => {
  const tab = await server.connect();

  await Promise.all([
    tab.request('subscribe-list', { id: 'l', type: 'all-issues' }),
    tab.request('list-labels'),
    tab.request('get-statuses'),
    tab.request('get-capabilities')
  ]);

  expect(commands).toEqual(['statuses', 'list', 'label', 'version']);
});

test('the statuses are read once for two lists that ask together', async () => {
  const tab = await server.connect();

  await Promise.all([
    tab.request('subscribe-list', { id: 'a', type: 'all-issues' }),
    tab.request('subscribe-list', { id: 'b', type: 'closed-issues' })
  ]);

  expect(commands).toEqual(['statuses', 'list', 'list']);
});
