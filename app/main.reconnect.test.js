import { expect, test, vi } from 'vitest';
import { bootstrap } from './main.js';
import { createWsClient } from './ws.js';

vi.mock('./ws.js', () => {
  /** @type {any[][]} */
  const sent = [];
  /** @type {(state: string) => void} */
  let onState = () => {};
  const client = {
    sent,
    is_project_gone: false,
    /**
     * @param {string} type
     * @param {any} payload
     */
    async send(type, payload) {
      sent.push([type, payload]);
      if (type === 'set-workspace' && client.is_project_gone) {
        throw new Error('No such project');
      }
      return type === 'list-workspaces'
        ? {
            workspaces: [{ path: '/ws/a', database: '/ws/a/.beads' }],
            current: { root_dir: '/ws/a', db_path: '/ws/a/.beads' }
          }
        : null;
    },
    on: () => () => {},
    /** @param {(state: string) => void} fn */
    onConnection(fn) {
      onState = fn;
      return () => {};
    },
    /** @param {string} state */
    enter: (state) => onState(state)
  };
  return {
    createWsClient: () => client,
    isDisconnected: (/** @type {any} */ err) => err?.code === 'disconnected'
  };
});

/**
 * Start the page on an open issue.
 */
async function start() {
  window.location.hash = '#/issues?issue=UI-1';
  document.body.innerHTML =
    '<button id="new-issue-btn"></button><main id="app"></main>';
  const client = /** @type {any} */ (createWsClient());
  bootstrap(/** @type {HTMLElement} */ (document.getElementById('app')));
  await settle();
  client.sent.length = 0;
  return client;
}

const offlineSign = () => document.querySelector('.offline-sign:not([hidden])');

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * @param {any[][]} sent
 */
function followed(sent) {
  return sent
    .filter(([type]) => type === 'subscribe-list')
    .map(([, payload]) => payload.id)
    .sort();
}

test('goes back to its workspace and lists after the connection was lost', async () => {
  const client = await start();

  client.enter('closed');
  client.enter('reconnecting');
  client.enter('closed');
  expect(offlineSign()?.textContent).toContain('Not connected');
  client.enter('open');
  await settle();

  expect(client.sent[0]).toEqual(['set-workspace', { path: '/ws/a' }]);
  expect(followed(client.sent)).toEqual([
    'catalog',
    'detail:UI-1',
    'tab:issues'
  ]);
  expect(offlineSign()).toBeNull();
});

test('sends no edit until the new connection is in the workspace', async () => {
  const client = await start();
  const create = () => {
    /** @type {HTMLInputElement} */ (
      document.querySelector('#new-title')
    ).value = 'Fix the kettle';
    /** @type {HTMLFormElement} */ (
      document.querySelector('#new-issue-form')
    ).requestSubmit();
  };
  document.getElementById('new-issue-btn')?.click();

  client.enter('closed');
  client.enter('open');
  create();
  await settle();

  expect(
    client.sent.some((/** @type {any[]} */ [type]) => type === 'create-issue')
  ).toBe(false);
  expect(document.querySelector('#new-issue-error')?.textContent).toContain(
    'Not connected'
  );
});

test('follows the project of the server when its own is gone', async () => {
  const client = await start();
  client.is_project_gone = true;

  client.enter('closed');
  client.enter('open');
  await settle();

  expect(client.sent.map((/** @type {any[]} */ [type]) => type)).toContain(
    'list-workspaces'
  );
  expect(followed(client.sent)).toContain('tab:issues');
});
