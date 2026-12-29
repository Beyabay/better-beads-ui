/**
 * How bd is run, with a real process that stands in for it.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { runBd } from './bd.js';

/** @type {string} */
let folder;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-process-'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(folder, { recursive: true, force: true });
});

/**
 * Let a script stand in for bd.
 *
 * @param {string} source
 */
function useScript(source) {
  const file = path.join(folder, 'bd.js');
  fs.writeFileSync(file, source, { mode: 0o755 });
  vi.stubEnv('BD_BIN', file);
}

const ECHO_STDIN = 'process.stdin.pipe(process.stdout);';

test('a bd that reads its input does not wait for it', async () => {
  useScript(ECHO_STDIN);

  const result = await runBd(['update', 'UI-1', '--title', '-'], {
    timeout_ms: 3000
  });

  expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
});

test('passes a long text through the input of bd', async () => {
  useScript(ECHO_STDIN);
  const input = '- ä text\n'.repeat(20_000);

  const result = await runBd(['update', 'UI-1', '--body-file', '-'], { input });

  expect(result.stdout).toBe(input);
});

test('survives a bd that ends before it read its input', async () => {
  useScript('process.exit(3);');
  const input = 'x'.repeat(2_000_000);

  const result = await runBd(['update', 'UI-1', '--body-file', '-'], { input });

  expect(result.code).toBe(3);
});

// The bd of npm is a script that starts the real one.
test.skipIf(process.platform === 'win32')(
  'the time limit also stops what bd started',
  async () => {
    const pid_file = path.join(folder, 'pid');
    useScript(`
      const { spawn } = require('node:child_process');
      const child = spawn('sleep', ['30'], { stdio: 'inherit' });
      require('node:fs').writeFileSync(${JSON.stringify(pid_file)}, String(child.pid));
    `);

    const result = await runBd(['update', 'UI-1'], { timeout_ms: 1000 });

    expect(result.stderr).toMatch(/took longer than 1 seconds/);
    const pid = Number(fs.readFileSync(pid_file, 'utf8'));
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow());
  }
);
