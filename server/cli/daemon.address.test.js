import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  readServerAddress,
  removePidFile,
  writeServerAddress
} from './daemon.js';

/** @type {string} */
let runtime_dir;

beforeEach(() => {
  runtime_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-address-'));
  vi.stubEnv('BDUI_RUNTIME_DIR', runtime_dir);
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(runtime_dir, { recursive: true, force: true });
});

test('remembers the address of the server', () => {
  writeServerAddress({ host: '0.0.0.0', port: 3001 });

  const address = readServerAddress();

  expect(address).toEqual({ host: '0.0.0.0', port: 3001 });
});

test('forgets the address together with the process id', () => {
  writeServerAddress({ host: '127.0.0.1', port: 3001 });

  removePidFile();

  expect(readServerAddress()).toBeNull();
});

test.each(['', 'not json', '{}', '{"host":"x","port":"3001"}'])(
  'ignores a damaged file with %j',
  (content) => {
    writeServerAddress({ host: 'x', port: 1 });
    const [file] = fs.readdirSync(runtime_dir);
    fs.writeFileSync(path.join(runtime_dir, file), content);

    const address = readServerAddress();

    expect(address).toBeNull();
  }
);
