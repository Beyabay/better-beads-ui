import { beforeEach, describe, expect, test, vi } from 'vitest';
import { runBd, runBdJson } from './bd.js';
import { dueValue, updateDue } from './due.js';
import { handleMessage } from './ws.js';

vi.mock('./bd.js', () => ({ runBd: vi.fn(), runBdJson: vi.fn() }));

const run = vi.mocked(runBd);
const runJson = vi.mocked(runBdJson);

beforeEach(() => {
  run.mockReset().mockResolvedValue({ code: 0, stdout: '', stderr: '' });
  runJson
    .mockReset()
    .mockResolvedValue({ code: 0, stdoutJson: [{ id: 'a-1' }] });
});

describe('dueValue', () => {
  test('keeps the picked day for browsers from Hawaii to New Zealand', () => {
    const value = String(dueValue('2027-03-10'));

    const days = [-10, 0, 13].map((hours) =>
      new Date(Date.parse(value) + hours * 3_600_000).toISOString().slice(0, 10)
    );

    expect(days).toEqual(['2027-03-10', '2027-03-10', '2027-03-10']);
  });

  test.each(['2027-02-31', '2027-13-01', '10.03.2027', 'tomorrow', ' '])(
    'refuses %j',
    (due) => {
      const value = dueValue(due);

      expect(value).toBeNull();
    }
  );
});

describe('updateDue', () => {
  test('replies with the updated issue', async () => {
    const result = await updateDue({ id: 'a-1', due: '2027-03-10' }, {});

    expect(result).toEqual({ ok: true, value: [{ id: 'a-1' }] });
    expect(run.mock.calls[0][0]).toEqual([
      'update',
      'a-1',
      '--due',
      '2027-03-10T10:00:00Z'
    ]);
  });

  test('clears the due date for an empty string', async () => {
    await updateDue({ id: 'a-1', due: '' }, {});

    expect(run.mock.calls[0][0]).toEqual(['update', 'a-1', '--due', '']);
  });

  test.each([
    {},
    { id: '', due: '' },
    { id: 'a-1' },
    { id: 'a-1', due: '2027-02-31' }
  ])('writes nothing for payload %j', async (payload) => {
    const result = await updateDue(payload, {});

    expect(result).toMatchObject({ ok: false, code: 'bad_request' });
    expect(run).not.toHaveBeenCalled();
  });

  test('passes on the error of bd', async () => {
    run.mockResolvedValue({ code: 1, stdout: '', stderr: 'no such issue' });

    const result = await updateDue({ id: 'a-9', due: '' }, {});

    expect(result).toEqual({
      ok: false,
      code: 'bd_error',
      message: 'no such issue'
    });
  });
});

describe('update-due message', () => {
  test('answers on the socket with the updated issue', async () => {
    const send = vi.fn();
    const socket = /** @type {any} */ ({ readyState: 1, OPEN: 1, send });
    const request = {
      id: 'r1',
      type: 'update-due',
      payload: { id: 'a-1', due: '2027-03-10' }
    };

    await handleMessage(socket, Buffer.from(JSON.stringify(request)));

    expect(JSON.parse(send.mock.calls[0][0])).toEqual({
      id: 'r1',
      ok: true,
      type: 'update-due',
      payload: [{ id: 'a-1' }]
    });
  });
});
