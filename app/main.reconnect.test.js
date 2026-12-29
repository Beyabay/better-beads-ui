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
    /**
     * @param {string} type
     * @param {any} payload
     */
    async send(type, payload) {
      sent.push([type, payload]);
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
  return { createWsClient: () => client, isDisconnected: () => false };
});

test('goes back to its workspace and lists after the connection was lost', async () => {
  window.location.hash = '#/issues?issue=UI-1';
  document.body.innerHTML = '<main id="app"></main>';
  const client = /** @type {any} */ (createWsClient());
  bootstrap(/** @type {HTMLElement} */ (document.getElementById('app')));
  await vi.waitFor(() =>
    expect(client.sent.map((/** @type {any[]} */ [t]) => t)).toContain(
      'list-workspaces'
    )
  );
  await Promise.resolve();
  client.sent.length = 0;

  client.enter('closed');
  client.enter('reconnecting');
  client.enter('closed');
  client.enter('open');

  const [first, ...rest] = client.sent;
  expect(first).toEqual(['set-workspace', { path: '/ws/a' }]);
  expect(
    rest
      .filter((/** @type {any[]} */ [type]) => type === 'subscribe-list')
      .map((/** @type {any[]} */ [, payload]) => payload.id)
      .sort()
  ).toEqual(['catalog', 'detail:UI-1', 'tab:issues']);
  expect(document.querySelectorAll('.toast--error')).toHaveLength(1);
});
