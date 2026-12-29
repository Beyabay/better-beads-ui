/**
 * When the lists are loaded again after a change.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { startWsServer } from '../test/ws-client.js';
import { runBd } from './bd.js';
import { fetchListForSubscription } from './list-adapters.js';

vi.mock('./bd.js', () => ({ runBd: vi.fn(), runBdJson: vi.fn() }));
vi.mock('./list-adapters.js', () => ({ fetchListForSubscription: vi.fn() }));

const fetchList = vi.mocked(fetchListForSubscription);

/** @type {Awaited<ReturnType<typeof startWsServer>>} */
let server;
/** @type {Awaited<ReturnType<typeof server.connect>>} */
let tab;
let reportChange = () => {};
let title = '';
/** @type {Promise<void> | undefined} */
let held;

/** Hold back every load until the returned function is called. */
function holdLoads() {
  let release = () => {};
  held = new Promise((resolve) => {
    release = () => {
      held = undefined;
      resolve();
    };
  });
  return release;
}

function lastTitle() {
  const { issue, issues } = tab.pushes('l').at(-1);
  return (issue || issues[0]).title;
}

beforeEach(async () => {
  title = 'first';
  held = undefined;
  fetchList.mockReset().mockImplementation(async (_spec, options) => {
    const issue = {
      id: 'X-1',
      title: `${title} in ${path.basename(String(options?.cwd))}`,
      updated_at: 1,
      closed_at: null
    };
    await held;
    return { ok: true, items: [issue] };
  });
  vi.mocked(runBd).mockResolvedValue({ code: 0, stdout: '', stderr: '' });
  server = await startWsServer({
    root_dir: path.join(os.tmpdir(), 'here'),
    refresh_debounce_ms: 5,
    watchDb: (_root_dir, onChange) => {
      reportChange = onChange;
      return { close() {} };
    }
  });
  tab = await server.connect();
  await tab.request('subscribe-list', { id: 'l', type: 'all-issues' });
  fetchList.mockClear();
});

afterEach(() => server.close());

test('a change during the refresh after an edit is not lost', async () => {
  const release = holdLoads();
  await tab.request('delete-issue', { id: 'X-2' });
  reportChange();
  await vi.waitFor(() => expect(fetchList).toHaveBeenCalledTimes(1));

  title = 'second';
  reportChange();
  release();

  await vi.waitFor(() => expect(lastTitle()).toBe('second in here'));
});

test('a second edit during the refresh after the first is not lost', async () => {
  const release = holdLoads();
  await tab.request('delete-issue', { id: 'X-2' });
  reportChange();
  await vi.waitFor(() => expect(fetchList).toHaveBeenCalledTimes(1));

  title = 'second';
  await tab.request('delete-issue', { id: 'X-3' });
  release();

  await vi.waitFor(() => expect(lastTitle()).toBe('second in here'));
});

test('a stream of changes keeps one refresh running and one waiting', async () => {
  const release = holdLoads();
  reportChange();
  await vi.waitFor(() => expect(fetchList).toHaveBeenCalledTimes(1));

  for (let i = 0; i < 15; i++) {
    reportChange();
    await new Promise((resolve) => setTimeout(resolve, 8));
  }
  const while_running = fetchList.mock.calls.length;
  release();
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(while_running).toBe(1);
  expect(fetchList).toHaveBeenCalledTimes(2);
});

test('a refresh that ends after a switch of project does not reach the new list', async () => {
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-other-'));
  const release = holdLoads();
  await tab.request('delete-issue', { id: 'X-2' });
  reportChange();
  await vi.waitFor(() => expect(fetchList).toHaveBeenCalledTimes(1));

  title = 'second';
  await tab.request('set-workspace', { path: other });
  const followed = tab.request('subscribe-list', {
    id: 'l',
    type: 'all-issues'
  });
  release();
  await followed;
  await new Promise((resolve) => setTimeout(resolve, 20));
  fs.rmSync(other, { recursive: true });

  const pushed = tab.pushes('l').slice(1);
  expect(pushed).toHaveLength(1);
  expect(lastTitle()).toBe(`second in ${path.basename(other)}`);
});

test('an open issue that is deleted elsewhere leaves its list', async () => {
  const detail = { id: 'd', type: 'issue-detail', params: { id: 'X-1' } };
  await tab.request('subscribe-list', detail);
  fetchList.mockResolvedValue({
    ok: false,
    error: { code: 'not_found', message: 'Issue X-1 not found' }
  });

  reportChange();

  await vi.waitFor(() =>
    expect(tab.pushes('d').at(-1)).toMatchObject({
      type: 'delete',
      issue_id: 'X-1'
    })
  );
  const late_tab = await server.connect();
  const reply = await late_tab.request('subscribe-list', detail);
  expect(reply).toMatchObject({ ok: false, error: { code: 'not_found' } });
});
