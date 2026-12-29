/**
 * `update-due` against the real `bd`. Skipped where `bd` is not installed.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { requestOnce } from '../test/ws-client.js';
import { attachWsServer } from './ws.js';

const bd_bin = process.env.BD_BIN || 'bd';

function hasBd() {
  try {
    execFileSync(bd_bin, ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!hasBd())('update-due with bd', { timeout: 60_000 }, () => {
  let cwd = '';
  let id = '';

  beforeAll(() => {
    process.env.BD_DISABLE_METRICS = '1';
    cwd = mkdtempSync(path.join(os.tmpdir(), 'bdui-due-'));
    execFileSync('git', ['init', '-q'], { cwd });
    execFileSync(bd_bin, ['init', '--prefix', 'due', '--non-interactive'], {
      cwd,
      stdio: 'ignore'
    });
    const created = execFileSync(bd_bin, ['create', 'Ship it', '--json'], {
      cwd,
      encoding: 'utf8'
    });
    id = JSON.parse(created).id;
    attachWsServer(createServer(), { root_dir: cwd });
  }, 60_000);

  afterAll(() => {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
  });

  test('sets and then clears the due date', async () => {
    const set = await requestOnce('update-due', { id, due: '2027-03-10' });
    const cleared = await requestOnce('update-due', { id, due: '' });

    expect(set).toMatchObject({
      ok: true,
      payload: { id, due_at: '2027-03-10T10:00:00Z' }
    });
    expect(cleared.ok).toBe(true);
    expect(JSON.stringify(cleared)).not.toContain('due_at');
  });
});
