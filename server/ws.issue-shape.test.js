/**
 * The issue that answers an edit against the one in the detail list.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { startWsServer } from '../test/ws-client.js';
import { runBd, runBdJson } from './bd.js';

vi.mock('./bd.js', () => ({
  runBd: vi.fn(async () => ({ code: 0, stdout: '', stderr: '' })),
  runBdJson: vi.fn()
}));

const ISSUE = {
  id: 'X-1',
  title: 'An epic',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z'
};

/** @type {Awaited<ReturnType<typeof startWsServer>>} */
let server;

beforeEach(async () => {
  vi.mocked(runBd).mockResolvedValue({ code: 0, stdout: '', stderr: '' });
  vi.mocked(runBdJson).mockImplementation(async (args) => ({
    code: 0,
    stdoutJson: args.includes('--include-dependents')
      ? [{ ...ISSUE, dependents: [{ id: 'X-1.1' }] }]
      : [ISSUE]
  }));
  server = await startWsServer({});
});

afterEach(() => server.close());

test.each([
  ['update-status', { id: 'X-1', status: 'closed' }],
  ['update-priority', { id: 'X-1', priority: 1 }],
  ['update-type', { id: 'X-1', type: 'epic' }],
  ['update-assignee', { id: 'X-1', assignee: 'mira' }],
  ['update-due', { id: 'X-1', due: '' }],
  ['edit-text', { id: 'X-1', field: 'title', value: 'An epic' }],
  ['label-add', { id: 'X-1', label: 'ui' }],
  ['label-remove', { id: 'X-1', label: 'ui' }],
  ['dep-add', { a: 'X-1', b: 'X-2' }],
  ['dep-remove', { a: 'X-2', b: 'X-1', view_id: 'X-1' }]
])('%s answers with the issue of the detail list', async (type, payload) => {
  const tab = await server.connect();
  await tab.request('subscribe-list', {
    id: 'detail',
    type: 'issue-detail',
    params: { id: 'X-1' }
  });

  const reply = await tab.request(type, payload);

  expect(reply.payload).toEqual(tab.pushes('detail')[0].issues[0]);
  expect(reply.payload.dependents).toEqual([{ id: 'X-1.1' }]);
});
