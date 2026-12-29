import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  getRuntimeDir,
  readPidFile,
  readServerAddress,
  removePidFile,
  writePidFile,
  writeServerAddress
} from './daemon.js';

const getuid = process.getuid;
/** @type {string} */
let runtime_dir;

beforeEach(() => {
  runtime_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-address-'));
  vi.stubEnv('BDUI_RUNTIME_DIR', runtime_dir);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.getuid = getuid;
  fs.rmSync(runtime_dir, { recursive: true, force: true });
});

test('remembers the address of the server', () => {
  writeServerAddress({ host: '0.0.0.0', port: 3001 });

  const address = readServerAddress();

  expect(address).toEqual({ host: '0.0.0.0', port: 3001 });
});

test('ignores the files of another user in a shared folder', () => {
  writePidFile(1234);
  writeServerAddress({ host: '127.0.0.1', port: 3001 });
  const { uid } = fs.statSync(runtime_dir);
  process.getuid = () => uid + 1;

  const pid = readPidFile();
  const address = readServerAddress();

  expect(pid).toBeNull();
  expect(address).toBeNull();
});

test('refuses a shared folder that another user made first', () => {
  vi.stubEnv('BDUI_RUNTIME_DIR', '');
  vi.stubEnv('XDG_RUNTIME_DIR', '');
  vi.spyOn(os, 'tmpdir').mockReturnValue(runtime_dir);
  const { uid } = fs.statSync(runtime_dir);
  process.getuid = () => uid + 1;

  const read = () => getRuntimeDir();

  expect(read).toThrow('BDUI_RUNTIME_DIR');
});

test('forgets the address together with the process id', () => {
  writeServerAddress({ host: '127.0.0.1', port: 3001 });

  removePidFile();

  expect(readServerAddress()).toBeNull();
});

test.each([
  '',
  'not json',
  '{}',
  '{"host":"x","port":"3001"}',
  '{"host":"x","port":70000}',
  '{"host":"x & calc","port":3001}',
  '{"host":"x@evil.example/","port":3001}'
])('ignores a damaged file with %j', (content) => {
  writeServerAddress({ host: 'x', port: 1 });
  const [file] = fs.readdirSync(runtime_dir);
  fs.writeFileSync(path.join(runtime_dir, file), content);

  const address = readServerAddress();

  expect(address).toBeNull();
});
