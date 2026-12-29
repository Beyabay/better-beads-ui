import { beforeEach, describe, expect, test, vi } from 'vitest';
import { runBd, runBdJson } from './bd.js';
import { jiraPull, jiraPush, jiraStatus } from './jira.js';
import { handleMessage } from './ws.js';

vi.mock('./bd.js', () => ({ runBd: vi.fn(), runBdJson: vi.fn() }));

const run = vi.mocked(runBd);
const runJson = vi.mocked(runBdJson);

beforeEach(() => {
  run.mockReset();
  runJson.mockReset();
});

describe('jiraStatus', () => {
  test('replies with the three fields the UI needs', async () => {
    runJson.mockResolvedValue({
      code: 0,
      stdoutJson: {
        configured: true,
        jira_url: 'http://jira.invalid',
        last_sync: '2026-12-01T10:00:00Z',
        pending_push: 2
      }
    });

    const result = await jiraStatus({}, {});

    expect(result).toEqual({
      ok: true,
      value: {
        configured: true,
        last_sync: '2026-12-01T10:00:00Z',
        pending_push: 2
      }
    });
  });

  test('passes on the error of bd', async () => {
    runJson.mockResolvedValue({ code: 1, stderr: 'no database' });

    const result = await jiraStatus({}, {});

    expect(result).toEqual({
      ok: false,
      code: 'bd_error',
      message: 'no database'
    });
  });
});

describe('jiraPush', () => {
  test.each([{}, { id: '' }, { id: 'a-1,a-2' }, { id: '--all' }, { id: 7 }])(
    'pushes nothing for payload %j',
    async (payload) => {
      const result = await jiraPush(payload, {});

      expect(result).toMatchObject({ ok: false, code: 'bad_request' });
      expect(run).not.toHaveBeenCalled();
    }
  );

  test('fails when bd exits with 0 and reports only a warning', async () => {
    run.mockResolvedValue({
      code: 0,
      stdout: '',
      stderr: 'Warning: Failed to create a-1 in Jira: 400\n'
    });

    const result = await jiraPush({ id: 'a-1' }, {});

    expect(result).toEqual({
      ok: false,
      code: 'bd_error',
      message: 'Warning: Failed to create a-1 in Jira: 400'
    });
  });
});

describe('jiraPull', () => {
  test('keeps the warnings of bd in the summary', async () => {
    run.mockResolvedValue({
      code: 0,
      stdout: 'Pulled 2 issues\n',
      stderr: 'Warning: one issue was skipped\n'
    });

    const result = await jiraPull({}, {});

    expect(result).toEqual({
      ok: true,
      value: { summary: 'Pulled 2 issues\nWarning: one issue was skipped' }
    });
  });

  test('fails when bd was stopped before it reported anything', async () => {
    run.mockResolvedValue({ code: 0, stdout: '', stderr: '' });

    const result = await jiraPull({}, {});

    expect(result).toEqual({
      ok: false,
      code: 'bd_error',
      message: 'bd jira sync --pull reported no result'
    });
  });
});

describe('jira messages', () => {
  /**
   * @param {string} type
   * @param {unknown} payload
   */
  async function send(type, payload) {
    const reply = vi.fn();
    const socket = /** @type {any} */ ({ readyState: 1, OPEN: 1, send: reply });
    const request = { id: 'r1', type, payload };
    await handleMessage(socket, Buffer.from(JSON.stringify(request)));
    return JSON.parse(reply.mock.calls[0][0]);
  }

  test('asking for the status syncs nothing', async () => {
    runJson.mockResolvedValue({ code: 0, stdoutJson: { configured: false } });

    const reply = await send('jira-status', {});

    expect(reply.payload).toEqual({
      configured: false,
      last_sync: '',
      pending_push: 0
    });
    expect(run).not.toHaveBeenCalled();
  });

  test.each([
    ['jira-pull', {}, ['jira', 'sync', '--pull']],
    ['jira-push', { id: 'a-1' }, ['jira', 'push', 'a-1']]
  ])('answers %s with a summary', async (type, payload, args) => {
    run.mockResolvedValue({ code: 0, stdout: 'Done\n', stderr: '' });

    const reply = await send(type, payload);

    expect(reply).toMatchObject({ ok: true, payload: { summary: 'Done' } });
    expect(run.mock.calls[0][0]).toEqual(args);
  });
});
