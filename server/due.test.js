import { beforeEach, describe, expect, test, vi } from 'vitest';
import { requestOnce } from '../test/ws-client.js';
import { runBd, runBdJson } from './bd.js';
import { dueValue } from './due.js';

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
      expect(() => dueValue(due)).toThrow('due must be a date');
    }
  );
});

describe('update-due', () => {
  test('replies with the updated issue', async () => {
    const reply = await requestOnce('update-due', {
      id: 'a-1',
      due: '2027-03-10'
    });

    expect(reply).toMatchObject({ ok: true, payload: { id: 'a-1' } });
    expect(run.mock.calls[0][0]).toEqual([
      'update',
      'a-1',
      '--due',
      '2027-03-10T10:00:00Z'
    ]);
  });

  test('clears the due date for an empty string', async () => {
    await requestOnce('update-due', { id: 'a-1', due: '' });

    expect(run.mock.calls[0][0]).toEqual(['update', 'a-1', '--due', '']);
  });

  test.each([
    {},
    { id: '', due: '' },
    { id: 'a-1' },
    { id: 'a-1', due: '2027-02-31' }
  ])('writes nothing for payload %j', async (payload) => {
    const reply = await requestOnce('update-due', payload);

    expect(reply.error.code).toBe('bad_request');
    expect(run).not.toHaveBeenCalled();
  });

  test('passes on the error of bd', async () => {
    run.mockResolvedValue({ code: 1, stdout: '', stderr: 'no such issue' });

    const reply = await requestOnce('update-due', { id: 'a-9', due: '' });

    expect(reply.error).toEqual({ code: 'bd_error', message: 'no such issue' });
  });
});
