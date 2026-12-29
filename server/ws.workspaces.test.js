/**
 * Several browser tabs on one server, each on its own workspace.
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

/** @type {string} */
let root;
/** @type {string} */
let project_a;
/** @type {string} */
let project_b;
/** @type {Awaited<ReturnType<typeof startWsServer>>} */
let server;
/**
 * The open database watchers: workspace folder to what reports a change.
 *
 * @type {Map<string, () => void>}
 */
const watchers = new Map();
/**
 * The title of the only issue of each workspace.
 *
 * @type {Map<string, string>}
 */
const titles = new Map();

/** @param {string} name */
function makeWorkspace(name) {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, '.beads'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.beads', 'metadata.json'), '{}');
  titles.set(dir, `issue of ${name}`);
  return dir;
}

/** Folders whose lists were loaded since the last reset. */
function loadedFolders() {
  return fetchList.mock.calls.map(([, options]) => options?.cwd);
}

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-tabs-'));
  vi.stubEnv('BEADS_DB', '');
  project_a = makeWorkspace('a');
  project_b = makeWorkspace('b');
  fetchList.mockReset().mockImplementation(async (_spec, options) => ({
    ok: true,
    items: [
      {
        id: 'X-1',
        title: titles.get(String(options?.cwd)),
        updated_at: 1,
        closed_at: null
      }
    ]
  }));
  vi.mocked(runBd)
    .mockReset()
    .mockResolvedValue({ code: 0, stdout: '', stderr: '' });
  server = await startWsServer({
    root_dir: project_a,
    refresh_debounce_ms: 5,
    watchDb: (root_dir, onChange) => {
      watchers.set(root_dir, onChange);
      return { close: () => watchers.delete(root_dir) };
    }
  });
});

afterEach(async () => {
  await server.close();
  watchers.clear();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

test('a tab keeps its workspace and its lists when another tab switches', async () => {
  const stays = await server.connect();
  const switches = await server.connect();
  await stays.request('subscribe-list', { id: 'all', type: 'all-issues' });

  await switches.request('set-workspace', { path: project_b });
  titles.set(project_a, 'changed in a');
  watchers.get(project_a)?.();

  await vi.waitFor(() =>
    expect(stays.pushes('all').at(-1)).toMatchObject({
      type: 'upsert',
      issue: { title: 'changed in a' }
    })
  );
});

test('an edit runs in the workspace of its own tab', async () => {
  const stays = await server.connect();
  const switches = await server.connect();
  await switches.request('set-workspace', { path: project_b });

  await stays.request('delete-issue', { id: 'X-1' });
  await switches.request('delete-issue', { id: 'X-1' });

  const folders = vi.mocked(runBd).mock.calls.map(([, opts]) => opts?.cwd);
  expect(folders).toEqual([project_a, project_b]);
});

test('messages sent right after set-workspace run in the new workspace', async () => {
  const tab = await server.connect();

  void tab.request('set-workspace', { path: project_b });
  await tab.request('subscribe-list', { id: 'all', type: 'all-issues' });

  expect(loadedFolders()).toEqual([project_b]);
  expect(tab.pushes('all')).toMatchObject([
    { type: 'snapshot', issues: [{ title: 'issue of b' }] }
  ]);
});

test('a change refreshes only the lists of its own workspace', async () => {
  const tab_a = await server.connect();
  const tab_b = await server.connect();
  await tab_b.request('set-workspace', { path: project_b });
  await tab_a.request('subscribe-list', { id: 'all', type: 'all-issues' });
  await tab_b.request('subscribe-list', { id: 'all', type: 'all-issues' });
  fetchList.mockClear();

  titles.set(project_b, 'changed in b');
  watchers.get(project_b)?.();
  await vi.waitFor(() => expect(tab_b.pushes('all')).toHaveLength(2));

  expect(loadedFolders()).toEqual([project_b]);
});

test('each workspace in use has one watcher, closed when the last tab leaves', async () => {
  const first = await server.connect();
  const second = await server.connect();
  await first.request('set-workspace', { path: project_b });
  await second.request('set-workspace', { path: project_b });
  expect([...watchers.keys()]).toEqual([project_b]);

  await first.close();
  await second.request('ping');
  expect([...watchers.keys()]).toEqual([project_b]);

  await second.request('set-workspace', { path: project_a });
  expect([...watchers.keys()]).toEqual([project_a]);

  await second.close();
  await vi.waitFor(() => expect(watchers.size).toBe(0));
});

test('set-workspace drops every list of its tab, also one still loading', async () => {
  const tab = await server.connect();
  await tab.request('subscribe-list', { id: 'loaded', type: 'all-issues' });
  /** @type {() => void} */
  let finishLoading = () => {};
  fetchList.mockImplementationOnce(async () => {
    await new Promise((resolve) => (finishLoading = () => resolve(null)));
    return { ok: true, items: [{ id: 'A-1', updated_at: 1, closed_at: null }] };
  });
  const late = tab.request('subscribe-list', {
    id: 'loading',
    type: 'ready-issues'
  });
  await vi.waitFor(() => expect(fetchList).toHaveBeenCalledTimes(2));

  const switched = await tab.request('set-workspace', { path: project_b });
  finishLoading();
  await late;
  fetchList.mockClear();
  watchers.get(project_b)?.();
  await new Promise((resolve) => setTimeout(resolve, 30));

  expect(switched.payload).toMatchObject({
    changed: true,
    workspace: { root_dir: project_b }
  });
  expect(tab.pushes('loading')).toEqual([]);
  expect(fetchList).not.toHaveBeenCalled();
});

test('set-workspace to the workspace in use keeps the lists', async () => {
  const tab = await server.connect();
  await tab.request('subscribe-list', { id: 'all', type: 'all-issues' });

  const reply = await tab.request('set-workspace', { path: project_a });
  titles.set(project_a, 'changed in a');
  watchers.get(project_a)?.();

  expect(reply.payload.changed).toBe(false);
  await vi.waitFor(() => expect(tab.pushes('all')).toHaveLength(2));
});
