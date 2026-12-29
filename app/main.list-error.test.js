import { expect, test, vi } from 'vitest';
import { bootstrap } from './main.js';
import { createWsClient } from './ws.js';

vi.mock('./ws.js', () => {
  /** @type {Record<string, (p: any) => void>} */
  const handlers = {};
  const client = {
    failing_list: '',
    /**
     * @param {string} type
     * @param {any} payload
     */
    async send(type, payload) {
      if (type === 'subscribe-list' && payload.id === client.failing_list) {
        throw new Error('database is locked');
      }
      return null;
    },
    /**
     * @param {string} type
     * @param {(p: any) => void} handler
     */
    on(type, handler) {
      handlers[type] = handler;
      return () => {};
    },
    /**
     * @param {string} type
     * @param {any} payload
     */
    trigger(type, payload) {
      handlers[type]?.(payload);
    },
    close() {},
    getState: () => 'open'
  };
  return { createWsClient: () => client, isDisconnected: () => false };
});

test('says once that a list could not be refreshed', () => {
  window.location.hash = '#/board';
  document.body.innerHTML = '<main id="app"></main>';
  const client = /** @type {any} */ (createWsClient());
  bootstrap(/** @type {HTMLElement} */ (document.getElementById('app')));
  const error = { code: 'bd_error', message: 'database is locked' };

  // The panel of a deleted issue fails too, and that is no news.
  client.trigger('list-error', { id: 'detail:UI-1', error });
  expect(document.querySelectorAll('.toast--error')).toHaveLength(0);

  client.trigger('list-error', { id: 'tab:board:ready', error });
  client.trigger('list-error', { id: 'tab:board:in-progress', error });
  const toasts = document.querySelectorAll('.toast--error');
  expect(toasts).toHaveLength(1);
  expect(toasts[0].textContent).toContain('database is locked');
});

test('says in the panel why its issue could not be loaded', () => {
  window.location.hash = '#/board?issue=UI-1';
  document.body.innerHTML = '<main id="app"></main>';
  const client = /** @type {any} */ (createWsClient());
  bootstrap(/** @type {HTMLElement} */ (document.getElementById('app')));

  client.trigger('list-error', {
    id: 'detail:UI-1',
    error: { code: 'bd_error', message: 'database is locked' }
  });

  expect(document.querySelector('#issue-dialog')?.textContent).toContain(
    'database is locked'
  );
});

test('says where a list is missing after the error was closed', async () => {
  window.location.hash = '#/issues';
  document.body.innerHTML = '<main id="app"></main>';
  const client = /** @type {any} */ (createWsClient());
  client.failing_list = 'tab:issues';
  bootstrap(/** @type {HTMLElement} */ (document.getElementById('app')));

  await vi.waitFor(() =>
    expect(document.querySelector('#fatal-error-dialog[open]')).not.toBeNull()
  );
  /** @type {HTMLElement} */ (
    document.querySelector('#fatal-error-close')
  ).click();

  expect(document.querySelector('#list-panel')?.textContent).toContain(
    'could not be loaded'
  );
});
