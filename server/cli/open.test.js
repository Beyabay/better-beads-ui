import { afterEach, describe, expect, test, vi } from 'vitest';
import { computeOpenCommand } from './open.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('computeOpenCommand', () => {
  test('returns macOS open command', () => {
    const r = computeOpenCommand('http://127.0.0.1:3000', 'darwin');

    expect(r.cmd).toBe('open');
    expect(r.args).toEqual(['http://127.0.0.1:3000']);
  });

  test('returns Linux xdg-open command', () => {
    const r = computeOpenCommand('http://127.0.0.1:3000', 'linux');

    expect(r.cmd).toBe('xdg-open');
    expect(r.args).toEqual(['http://127.0.0.1:3000']);
  });

  test('returns Windows start command via the cmd.exe of the system', () => {
    vi.stubEnv('SystemRoot', 'D:\\Win');

    const r = computeOpenCommand('http://127.0.0.1:3000', 'win32');

    expect(r.cmd).toBe('D:\\Win\\System32\\cmd.exe');
    expect(r.args.slice(0, 3)).toEqual(['/c', 'start', '']);
    expect(r.args[r.args.length - 1]).toBe('http://127.0.0.1:3000');
  });
});
