import { spawn as spawnMock } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi
} from 'vitest';
import { getBdCapabilities, getGitUserName, runBd, runBdJson } from './bd.js';

// Mock child_process.spawn before importing the module under test
vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

/**
 * @param {string} stdoutText
 * @param {string} stderrText
 * @param {number} code
 */
function makeFakeProc(stdoutText, stderrText, code) {
  const cp = /** @type {any} */ (new EventEmitter());
  const out = new PassThrough();
  const err = new PassThrough();
  cp.stdout = out;
  cp.stderr = err;
  // Simulate async emission
  setTimeout(() => {
    if (stdoutText) {
      out.write(stdoutText);
    }
    out.end();
    if (stderrText) {
      err.write(stderrText);
    }
    err.end();
    cp.emit('close', code);
  }, 0);
  return cp;
}

/** Create a child process that closes only when directed by the test. */
function makeControlledProc() {
  const cp = /** @type {any} */ (new EventEmitter());
  const out = new PassThrough();
  const err = new PassThrough();
  cp.stdout = out;
  cp.stderr = err;
  return {
    cp,
    close() {
      out.end();
      err.end();
      cp.emit('close', 0);
    }
  };
}

const mockedSpawn = /** @type {import('vitest').Mock} */ (spawnMock);
/** @type {string[]} */
const temp_dirs = [];

function make_temp_dir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-bd-'));
  temp_dirs.push(dir);
  return dir;
}

/**
 * @param {unknown[]} values
 * @param {number} length
 */
async function waitForLength(values, length) {
  for (let index = 0; index < 20; index += 1) {
    if (values.length >= length) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`timed out waiting for length ${length}`);
}

beforeEach(() => {
  mockedSpawn.mockReset();
  // Any file that exists; spawn is mocked.
  vi.stubEnv('BD_BIN', process.execPath);
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of temp_dirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
});

describe('runBd', () => {
  test('says that bd was not found and where to get it', async () => {
    vi.stubEnv('BD_BIN', path.join(make_temp_dir(), 'bd'));

    const res = await runBd(['list']);

    expect(res.code).toBe(127);
    expect(res.stderr).toMatch(/bd was not found.*https:.*BD_BIN/);
    expect(mockedSpawn).not.toHaveBeenCalled();
  });

  test('finds bd after it was installed', async () => {
    const bd_bin = path.join(make_temp_dir(), 'bd.exe');
    vi.stubEnv('BD_BIN', bd_bin);
    await runBd(['list']);
    fs.writeFileSync(bd_bin, '', { mode: 0o755 });
    mockedSpawn.mockReturnValueOnce(makeFakeProc('ok', '', 0));

    const res = await runBd(['list']);

    expect(res.stdout).toBe('ok');
    expect(mockedSpawn.mock.calls[0][0]).toBe(bd_bin);
  });

  test('names a workspace folder that is gone', async () => {
    const cwd = path.join(make_temp_dir(), 'gone');
    const proc = /** @type {any} */ (new EventEmitter());
    mockedSpawn.mockReturnValueOnce(proc);

    const running = runBd(['list'], { cwd });
    await waitForLength(mockedSpawn.mock.calls, 1);
    proc.emit('error', new Error('spawn ENOENT'));
    const res = await running;

    expect(res.code).toBe(127);
    expect(res.stderr).toContain(cwd);
  });

  test('prepends --sandbox by default', async () => {
    mockedSpawn.mockReturnValueOnce(makeFakeProc('ok', '', 0));
    await runBd(['list', '--json']);

    const args = mockedSpawn.mock.calls[0][1];
    expect(args[0]).toBe('--sandbox');
    expect(args.slice(1)).toEqual(['--readonly', 'list', '--json']);
  });

  test('does not duplicate --sandbox when caller already provides it', async () => {
    mockedSpawn.mockReturnValueOnce(makeFakeProc('ok', '', 0));
    await runBd(['--sandbox', 'list', '--json']);

    const args = mockedSpawn.mock.calls[0][1];
    expect(args).toEqual(['--sandbox', 'list', '--json']);
  });

  test('allows disabling default sandbox via BDUI_BD_SANDBOX', async () => {
    const prev = process.env.BDUI_BD_SANDBOX;
    process.env.BDUI_BD_SANDBOX = '0';
    mockedSpawn.mockReturnValueOnce(makeFakeProc('ok', '', 0));

    await runBd(['list', '--json']);

    const args = mockedSpawn.mock.calls[0][1];
    expect(args).toEqual(['--readonly', 'list', '--json']);

    if (prev === undefined) {
      delete process.env.BDUI_BD_SANDBOX;
    } else {
      process.env.BDUI_BD_SANDBOX = prev;
    }
  });

  test('returns stdout/stderr and exit code', async () => {
    mockedSpawn.mockReturnValueOnce(makeFakeProc('ok', '', 0));
    const res = await runBd(['--version']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('ok');
  });

  test('non-zero exit propagates code and stderr', async () => {
    mockedSpawn.mockReturnValueOnce(makeFakeProc('', 'boom', 1));
    const res = await runBd(['list']);
    expect(res.code).toBe(1);
    expect(res.stderr).toContain('boom');
  });

  test('sets BEADS_DB for workspace-local SQLite db', async () => {
    const root = make_temp_dir();
    const beads_dir = path.join(root, '.beads');
    fs.mkdirSync(beads_dir, { recursive: true });
    const workspace_db = path.join(beads_dir, 'ui.db');
    fs.writeFileSync(workspace_db, '');

    mockedSpawn.mockReturnValueOnce(makeFakeProc('ok', '', 0));
    await runBd(['list'], { cwd: root, env: {} });

    const options = mockedSpawn.mock.calls[0][2];
    expect(options.env.BEADS_DB).toBe(workspace_db);
  });

  test('does not force BEADS_DB when workspace has no local SQLite db', async () => {
    const root = make_temp_dir();

    mockedSpawn.mockReturnValueOnce(makeFakeProc('ok', '', 0));
    await runBd(['list'], { cwd: root, env: {} });

    const options = mockedSpawn.mock.calls[0][2];
    expect(options.env.BEADS_DB).toBeUndefined();
  });

  test('preserves explicit BEADS_DB from caller env', async () => {
    mockedSpawn.mockReturnValueOnce(makeFakeProc('ok', '', 0));
    await runBd(['list'], { env: { BEADS_DB: '/custom/workspace.db' } });

    const options = mockedSpawn.mock.calls[0][2];
    expect(options.env.BEADS_DB).toBe('/custom/workspace.db');
  });

  test('logs non-zero exit with args and stderr (parity with runBdJson)', async () => {
    // Enable the bd debug namespace and capture stderr writes so we can
    // assert the new exit log fires. Without this log, write failures from
    // mutation handlers (which use runBd, not runBdJson) leave no trace.
    const debug_mod = await import('debug');
    const prev_enabled = process.env.DEBUG;
    debug_mod.default.enable('better-beads-ui:bd');

    /** @type {string[]} */
    const captured = [];
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(
      /** @param {any} chunk */ (chunk) => {
        captured.push(String(chunk));
        return true;
      }
    );

    try {
      mockedSpawn.mockReturnValueOnce(makeFakeProc('', 'boom', 2));
      const res = await runBd(['update', 'UI-7', '--status', 'in_progress']);
      expect(res.code).toBe(2);

      const joined = captured.join('');
      expect(joined).toMatch(/better-beads-ui:bd/);
      expect(joined).toMatch(/code 2/);
      expect(joined).toMatch(/update/);
      expect(joined).toMatch(/boom/);
    } finally {
      spy.mockRestore();
      if (prev_enabled === undefined) {
        debug_mod.default.disable();
      } else {
        debug_mod.default.enable(prev_enabled);
      }
    }
  });

  test('runs interactive commands before queued background commands', async () => {
    /** @type {string[]} */
    const order = [];
    mockedSpawn.mockImplementation((_bin, args) => {
      const command = /** @type {string[]} */ (args)
        .filter((arg) => !['--sandbox', '--readonly'].includes(arg))
        .join(' ');
      order.push(command);
      return makeFakeProc('ok', '', 0);
    });

    const first = runBd(['list', 'background-1'], {
      priority: 'background'
    });
    const second = runBd(['list', 'background-2'], {
      priority: 'background'
    });
    const interactive = runBd(['show', 'interactive']);
    await Promise.all([first, second, interactive]);

    expect(order).toEqual([
      'list background-1',
      'show interactive',
      'list background-2'
    ]);
  });

  test('runs background commands after bounded interactive bursts', async () => {
    /** @type {string[]} */
    const order = [];
    mockedSpawn.mockImplementation((_bin, args) => {
      const command = /** @type {string[]} */ (args)
        .filter((arg) => !['--sandbox', '--readonly'].includes(arg))
        .join(' ');
      order.push(command);
      return makeFakeProc('ok', '', 0);
    });

    const first = runBd(['show', 'interactive-0']);
    const background = runBd(['list', 'background'], {
      priority: 'background'
    });
    const interactive = Array.from({ length: 5 }, (_value, index) =>
      runBd(['show', `interactive-${index + 1}`])
    );
    await Promise.all([first, background, ...interactive]);

    expect(order).toEqual([
      'show interactive-0',
      'show interactive-1',
      'show interactive-2',
      'show interactive-3',
      'show interactive-4',
      'list background',
      'show interactive-5'
    ]);
  });

  test('does not count bursts while no background work is waiting', async () => {
    /** @type {string[]} */
    const order = [];
    /** @type {Array<() => void>} */
    const close_spawned = [];
    mockedSpawn.mockImplementation((_bin, args) => {
      const command = /** @type {string[]} */ (args)
        .filter((arg) => !['--sandbox', '--readonly'].includes(arg))
        .join(' ');
      order.push(command);
      const proc = makeControlledProc();
      close_spawned.push(proc.close);
      return proc.cp;
    });

    const first = runBd(['show', 'interactive-0']);
    const initial = Array.from({ length: 4 }, (_value, index) =>
      runBd(['show', `interactive-${index + 1}`])
    );
    await waitForLength(order, 1);
    for (let index = 0; index < 4; index += 1) {
      close_spawned[index]();
      await waitForLength(order, index + 2);
    }

    const background = runBd(['list', 'background'], {
      priority: 'background'
    });
    const late_interactive = runBd(['show', 'interactive-5']);
    close_spawned[4]();
    await waitForLength(order, 6);
    close_spawned[5]();
    await waitForLength(order, 7);
    close_spawned[6]();
    await Promise.all([first, ...initial, background, late_interactive]);

    expect(order).toEqual([
      'show interactive-0',
      'show interactive-1',
      'show interactive-2',
      'show interactive-3',
      'show interactive-4',
      'show interactive-5',
      'list background'
    ]);
  });

  test('reports a command that cannot be started and continues', async () => {
    mockedSpawn
      .mockImplementationOnce(() => {
        throw new Error('spawn ENAMETOOLONG');
      })
      .mockReturnValueOnce(makeFakeProc('ok', '', 0));

    const failed = runBd(['list', 'first'], { priority: 'background' });
    const succeeded = runBd(['show', 'second']);

    await expect(failed).resolves.toMatchObject({
      code: 127,
      stderr: expect.stringContaining('ENAMETOOLONG')
    });
    await expect(succeeded).resolves.toMatchObject({ code: 0 });
  });
});

/**
 * Pretend to be a bd of some version: `help` holds the help of its commands.
 *
 * @param {{ version?: string, help?: Record<string, string> }} bd
 */
function mockBd({ version = '', help = {} }) {
  // A binary of its own, so nothing is remembered from another test.
  const bd_bin = path.join(make_temp_dir(), 'bd.exe');
  fs.writeFileSync(bd_bin, '', { mode: 0o755 });
  vi.stubEnv('BD_BIN', bd_bin);
  mockedSpawn.mockImplementation((_bin, args) => {
    const [command, flag] = /** @type {string[]} */ (args).filter(
      (arg) => arg !== '--sandbox' && arg !== '--readonly'
    );
    if (command === 'version') {
      return makeFakeProc(`bd version ${version} (abc: HEAD@abc)`, '', 0);
    }
    return makeFakeProc(flag === '--help' ? help[command] : '[]', '', 0);
  });
}

/** @returns {string[][]} The arguments of every bd call. */
function bdCalls() {
  return mockedSpawn.mock.calls.map((call) => call[1]);
}

describe('flags that some versions of bd lack', () => {
  test('leaves out a flag the installed bd does not know', async () => {
    mockBd({ help: { show: '  --json  Output JSON' } });

    await runBd(['show', 'UI-1', '--json', '--include-dependents']);

    expect(bdCalls().at(-1)).toEqual([
      '--sandbox',
      '--readonly',
      'show',
      'UI-1',
      '--json'
    ]);
  });

  test('keeps a flag the installed bd knows', async () => {
    mockBd({ help: { list: '      --tree   Hierarchical (default true)' } });

    await runBd(['list', '--json', '--tree=false']);

    expect(bdCalls().at(-1)).toContain('--tree=false');
  });

  test('asks bd for its flags once per command', async () => {
    mockBd({ help: { list: '--tree', show: '--include-dependents' } });

    await runBd(['list', '--tree=false']);
    await runBd(['list', '--tree=false']);
    await runBd(['show', 'UI-1', '--include-dependents']);

    const help_calls = bdCalls().filter((args) => args.includes('--help'));
    expect(help_calls).toHaveLength(2);
  });
});

describe('getBdCapabilities', () => {
  test.each([
    ['1.0.0', true],
    ['1.4.2', true],
    ['1.10.0', true],
    ['2.0.0-rc.1', true],
    ['0.47.0', false],
    ['0.63.3', false]
  ])('judges version %s', async (version, bd_supported) => {
    mockBd({ version });

    const capabilities = await getBdCapabilities();

    expect(capabilities).toEqual({
      bd_version: version,
      bd_minimum: '1.0.0',
      bd_supported
    });
  });

  test('passes on that bd was not found', async () => {
    vi.stubEnv('BD_BIN', path.join(make_temp_dir(), 'bd'));

    const capabilities = await getBdCapabilities();

    expect(capabilities).toMatchObject({
      message: expect.stringContaining('bd was not found')
    });
  });
});

describe('reads and writes', () => {
  test.each([
    [['list', '--json']],
    [['show', 'UI-1', '--json']],
    [['epic', 'status', '--json']],
    [['label', 'list-all', '--json']],
    [['comments', 'UI-1', '--json']]
  ])('runs %j read-only', async (args) => {
    mockBd({});

    await runBd(args);

    expect(bdCalls().at(-1)).toEqual(['--sandbox', '--readonly', ...args]);
  });

  test.each([
    [['update', 'UI-1', '--title', 'list']],
    [['label', 'add', 'UI-1', '--', 'x']],
    [['comments', 'add', 'UI-1', '--', 'x']],
    [['--actor', 'Mira', 'comments', 'add', 'UI-1', '--', 'x']],
    [['create', '--title=x']]
  ])('lets %j write', async (args) => {
    mockBd({});

    await runBd(args);

    expect(bdCalls().at(-1)).toEqual(['--sandbox', ...args]);
  });
});

describe('a locked database', () => {
  const LOCKED =
    'failed to open database: embeddeddolt: another process holds the exclusive lock on /x/.beads/embeddeddolt; the embedded backend supports only one writer at a time';

  test('tries again until the lock is free', async () => {
    mockedSpawn
      .mockImplementationOnce(() => makeFakeProc('', LOCKED, 1))
      .mockImplementationOnce(() => makeFakeProc('', LOCKED, 1))
      .mockImplementationOnce(() => makeFakeProc('ok', '', 0));

    const res = await runBd(['update', 'UI-1', '--status', 'open']);

    expect(res).toMatchObject({ code: 0, stdout: 'ok' });
  });

  test('gives up with the message of bd', async () => {
    vi.useFakeTimers();
    mockedSpawn.mockImplementation(() => makeFakeProc('', LOCKED, 1));

    const running = runBd(['list']);
    await vi.advanceTimersByTimeAsync(60_000);
    const res = await running;
    vi.useRealTimers();

    expect(res).toMatchObject({ code: 1, stderr: LOCKED });
  });

  test('does not repeat a call that failed for another reason', async () => {
    mockedSpawn.mockImplementation(() => makeFakeProc('', 'not found', 1));

    await runBd(['update', 'UI-1', '--status', 'open']);

    expect(mockedSpawn).toHaveBeenCalledTimes(1);
  });
});

describe('a bd that does not finish', () => {
  test('fails and says that bd took too long', async () => {
    const cp = makeControlledProc().cp;
    cp.kill = (/** @type {string} */ signal) => cp.emit('close', null, signal);
    mockedSpawn.mockReturnValueOnce(cp);

    const res = await runBd(['update', 'UI-1', '--status', 'closed'], {
      timeout_ms: 10
    });

    expect(res.code).toBeGreaterThan(0);
    expect(res.stderr).toBe(
      'bd took longer than 0.01 seconds and was stopped.'
    );
  });

  test('has a time limit nobody has to ask for', async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const cp = makeControlledProc().cp;
    cp.kill = (/** @type {string} */ signal) => cp.emit('close', null, signal);
    mockedSpawn.mockReturnValueOnce(cp);

    const result = runBd(['update', 'UI-1', '--status', 'closed']);
    await vi.advanceTimersByTimeAsync(10 * 60_000);

    const res = await result;
    expect(res.stderr).toMatch(/took longer than \d+ seconds/);
  });

  test('fails when something else stops bd', async () => {
    const cp = makeControlledProc().cp;
    mockedSpawn.mockReturnValueOnce(cp);

    const result = runBd(['update', 'UI-1', '--status', 'closed']);
    await waitForLength(mockedSpawn.mock.calls, 1);
    cp.emit('close', null, 'SIGTERM');

    const res = await result;
    expect(res.code).toBeGreaterThan(0);
    expect(res.stderr).toBe('bd was stopped by SIGTERM.');
  });
});

describe('errors of bd', () => {
  test('leaves out the usage text bd prints after an error', async () => {
    mockedSpawn.mockImplementation(() =>
      makeFakeProc('', 'Error: unknown flag: --x\nUsage:\n  bd list [flags]', 1)
    );

    const res = await runBd(['list', '--x']);

    expect(res.stderr).toBe('Error: unknown flag: --x\n');
  });
});

describe('runBdJson', () => {
  test('parses valid JSON output', async () => {
    const json = JSON.stringify([{ id: 'UI-1' }]);
    mockedSpawn.mockReturnValueOnce(makeFakeProc(json, '', 0));
    const res = await runBdJson(['list', '--json']);
    expect(res.code).toBe(0);
    expect(Array.isArray(res.stdoutJson)).toBe(true);
  });

  test('invalid JSON yields stderr message with code 0', async () => {
    mockedSpawn.mockReturnValueOnce(makeFakeProc('not-json', '', 0));
    const res = await runBdJson(['list', '--json']);
    expect(res.code).toBe(0);
    expect(res.stderr).toContain('Invalid JSON');
  });

  test('non-zero exit returns code and stderr', async () => {
    mockedSpawn.mockReturnValueOnce(makeFakeProc('', 'oops', 2));
    const res = await runBdJson(['list', '--json']);
    expect(res.code).toBe(2);
    expect(res.stderr).toContain('oops');
  });
});

describe('getGitUserName', () => {
  test('returns git user name on success', async () => {
    mockedSpawn.mockReturnValueOnce(makeFakeProc('Alice Smith\n', '', 0));
    const name = await getGitUserName();
    expect(name).toBe('Alice Smith');
  });

  test('returns empty string on failure', async () => {
    mockedSpawn.mockReturnValueOnce(makeFakeProc('', 'error', 1));
    const name = await getGitUserName();
    expect(name).toBe('');
  });

  test('runs the git of the PATH, not one in the project folder', async () => {
    const name = process.platform === 'win32' ? 'git.exe' : 'git';
    const tools_dir = make_temp_dir();
    const project_dir = make_temp_dir();
    for (const dir of [tools_dir, project_dir]) {
      fs.writeFileSync(path.join(dir, name), '', { mode: 0o755 });
    }
    vi.stubEnv('PATH', tools_dir);
    mockedSpawn.mockReturnValueOnce(makeFakeProc('Alice', '', 0));

    await getGitUserName({ cwd: project_dir });

    expect(mockedSpawn.mock.calls[0][0]).toBe(path.join(tools_dir, name));
  });
});
