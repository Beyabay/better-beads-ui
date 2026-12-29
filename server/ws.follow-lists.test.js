/**
 * How a client moves its lists from one filter to the next without waiting.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { startWsServer } from '../test/ws-client.js';
import { fetchListForSubscription } from './list-adapters.js';

vi.mock('./list-adapters.js', () => ({ fetchListForSubscription: vi.fn() }));

const fetchList = vi.mocked(fetchListForSubscription);

/** @type {Awaited<ReturnType<typeof startWsServer>>} */
let server;
/** @type {Awaited<ReturnType<typeof server.connect>>} */
let tab;
let reportChange = () => {};
/**
 * The title of the only issue in the lists of each type.
 *
 * @type {Record<string, string>}
 */
let titles = {};
/**
 * Lists that wait before they load.
 *
 * @type {Map<string, Promise<void>>}
 */
const held = new Map();

/**
 * Hold back the lists of a type until the returned function is called.
 *
 * @param {string} type
 */
function hold(type) {
  let release = () => {};
  held.set(type, new Promise((resolve) => (release = resolve)));
  return release;
}

/** @param {string} list_id */
function titlesPushed(list_id) {
  return tab
    .pushes(list_id)
    .map(({ issue, issues }) => (issue || issues[0]).title);
}

beforeEach(async () => {
  titles = {};
  held.clear();
  fetchList.mockReset().mockImplementation(async ({ type }) => {
    const title = titles[type] || type;
    await held.get(type);
    return {
      ok: true,
      items: [{ id: 'X-1', title, updated_at: 1, closed_at: null }]
    };
  });
  server = await startWsServer({
    refresh_debounce_ms: 5,
    watchDb: (_root_dir, onChange) => {
      reportChange = onChange;
      return { close() {} };
    }
  });
  tab = await server.connect();
});

afterEach(() => server.close());

test('the last subscribe-list for an id wins over one that still loads', async () => {
  const release = hold('all-issues');
  const first = tab.request('subscribe-list', { id: 'l', type: 'all-issues' });
  await tab.request('subscribe-list', { id: 'l', type: 'ready-issues' });

  release();
  const reply = await first;

  expect(reply).toMatchObject({
    ok: true,
    payload: { id: 'l', superseded: true }
  });
  expect(titlesPushed('l')).toEqual(['ready-issues']);
});

test('unsubscribe-list wins over a list that still loads', async () => {
  const release = hold('all-issues');
  const first = tab.request('subscribe-list', { id: 'l', type: 'all-issues' });
  await tab.request('unsubscribe-list', { id: 'l' });

  release();
  await first;

  expect(titlesPushed('l')).toEqual([]);
});

test('an id used for another list lets go of the first one', async () => {
  await tab.request('subscribe-list', { id: 'l', type: 'all-issues' });
  await tab.request('subscribe-list', { id: 'l', type: 'ready-issues' });
  await tab.request('unsubscribe-list', { id: 'l' });
  await tab.request('subscribe-list', { id: 'other', type: 'epics' });
  fetchList.mockClear();

  titles = { epics: 'changed' };
  reportChange();
  await vi.waitFor(() => expect(tab.pushes('other')).toHaveLength(2));

  expect(fetchList.mock.calls.map(([{ type }]) => type)).toEqual(['epics']);
});

test('following the same list again sends a fresh snapshot', async () => {
  await tab.request('subscribe-list', { id: 'l', type: 'all-issues' });
  titles = { 'all-issues': 'changed' };

  await tab.request('subscribe-list', { id: 'l', type: 'all-issues' });

  const [first, second] = tab.pushes('l');
  expect(second).toMatchObject({
    type: 'snapshot',
    issues: [{ title: 'changed' }]
  });
  expect(second.revision).toBeGreaterThan(first.revision);
});

test('a tab hears of a change that another tab loaded first', async () => {
  await tab.request('subscribe-list', { id: 'l', type: 'all-issues' });
  titles = { 'all-issues': 'changed' };

  const other = await server.connect();
  await other.request('subscribe-list', { id: 'l', type: 'all-issues' });
  reportChange();

  await vi.waitFor(() =>
    expect(titlesPushed('l')).toEqual(['all-issues', 'changed'])
  );
});

test('a change made while a list loads reaches it afterwards', async () => {
  const release = hold('all-issues');
  const loading = tab.request('subscribe-list', {
    id: 'l',
    type: 'all-issues'
  });
  await vi.waitFor(() => expect(fetchList).toHaveBeenCalled());

  titles = { 'all-issues': 'changed' };
  reportChange();
  await new Promise((resolve) => setTimeout(resolve, 20));
  release();
  await loading;

  await vi.waitFor(() =>
    expect(titlesPushed('l')).toEqual(['all-issues', 'changed'])
  );
});

test('a tab that closes while a list loads leaves nothing behind', async () => {
  const other = await server.connect();
  await other.request('subscribe-list', { id: 'o', type: 'epics' });
  const release = hold('all-issues');
  void tab.request('subscribe-list', { id: 'l', type: 'all-issues' });
  await vi.waitFor(() => expect(fetchList).toHaveBeenCalledTimes(2));

  await tab.close();
  release();
  await other.request('ping');
  fetchList.mockClear();
  reportChange();

  await vi.waitFor(() => expect(fetchList).toHaveBeenCalled());
  expect(fetchList.mock.calls.map(([{ type }]) => type)).toEqual(['epics']);
});

test('two lists with the same filter share one load', async () => {
  const release = hold('all-issues');
  const both = Promise.all([
    tab.request('subscribe-list', { id: 'issues', type: 'all-issues' }),
    tab.request('subscribe-list', { id: 'catalog', type: 'all-issues' })
  ]);
  await vi.waitFor(() => expect(fetchList).toHaveBeenCalled());

  release();
  await both;

  expect(fetchList).toHaveBeenCalledTimes(1);
  expect(titlesPushed('issues')).toEqual(['all-issues']);
  expect(titlesPushed('catalog')).toEqual(['all-issues']);
});

test('ping answers while a list is loading', async () => {
  const release = hold('all-issues');
  const loading = tab.request('subscribe-list', {
    id: 'l',
    type: 'all-issues'
  });

  const reply = await tab.request('ping');

  expect(reply.ok).toBe(true);
  release();
  await loading;
});

test('every push names the filter it belongs to', async () => {
  const items = (/** @type {string[]} */ ...ids) => ({
    ok: /** @type {const} */ (true),
    items: ids.map((id) => ({ id, updated_at: 1, closed_at: null }))
  });
  fetchList
    .mockResolvedValueOnce(items('X-1'))
    .mockResolvedValueOnce(items('X-2'))
    .mockResolvedValueOnce({
      ok: false,
      error: { code: 'bd_error', message: 'disk full' }
    });
  const params = { closed: true, parent: 'X-9' };
  await tab.request('subscribe-list', { id: 'l', type: 'all-issues', params });
  reportChange();
  await vi.waitFor(() => expect(tab.pushes('l')).toHaveLength(3));
  reportChange();
  await vi.waitFor(() => expect(tab.pushes('l')).toHaveLength(4));

  const pushed = tab.pushes('l').map(({ type, key }) => [type, key]);

  const key = 'all-issues?closed=true&parent=X-9';
  expect(pushed).toEqual([
    ['snapshot', key],
    ['upsert', key],
    ['delete', key],
    ['list-error', key]
  ]);
});
