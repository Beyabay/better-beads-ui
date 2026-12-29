import { beforeEach, expect, test, vi } from 'vitest';
import { bootstrap } from './main.js';
import { createWsClient } from './ws.js';

vi.mock('./ws.js', () => {
  /** @type {Record<string, (p: any) => void>} */
  const handlers = {};
  const client = {
    async send() {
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
     * @param {string} id
     * @param {any[]} issues
     */
    pushList(id, issues) {
      handlers.snapshot({ type: 'snapshot', id, revision: 1, issues });
    },
    close() {},
    getState: () => 'open'
  };
  return { createWsClient: () => client };
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * @param {string} hash
 */
async function start(hash) {
  window.location.hash = hash;
  document.body.innerHTML =
    '<a class="skip-link" href="#app">Skip</a><main id="app" tabindex="-1"></main>';
  bootstrap(/** @type {HTMLElement} */ (document.getElementById('app')));
  await settle();
  return /** @type {any} */ (createWsClient());
}

function openId() {
  return document.querySelector('#issue-dialog-title')?.textContent?.trim();
}

beforeEach(() => {
  window.localStorage.clear();
});

test('Next goes past an issue that is in two lanes', async () => {
  const client = await start('#/board');
  const both = { id: 'UI-2', title: 'Two', status: 'in_progress', priority: 1 };
  client.pushList('tab:board:blocked', [
    { id: 'UI-1', title: 'One', status: 'open', priority: 0 },
    both
  ]);
  client.pushList('catalog', [
    both,
    { id: 'UI-3', title: 'Three', status: 'in_progress', priority: 2 }
  ]);
  await settle();
  const cards = Array.from(document.querySelectorAll('.board-card'), (el) =>
    el.getAttribute('data-issue-id')
  );
  expect(cards).toEqual(['UI-1', 'UI-2', 'UI-2', 'UI-3']);
  /** @type {HTMLElement} */ (document.querySelector('.board-card')).click();
  await settle();
  const next = /** @type {HTMLButtonElement} */ (
    document.querySelector('#issue-dialog [aria-label="Next issue"]')
  );

  next.click();
  await settle();
  expect(openId()).toBe('UI-2');
  next.click();
  await settle();

  expect(openId()).toBe('UI-3');
});

test('skips to the issues and stays in the view', async () => {
  await start('#/board');
  const link = /** @type {HTMLElement} */ (
    document.querySelector('.skip-link')
  );

  link.click();
  await settle();

  expect(document.activeElement).toBe(document.getElementById('app'));
  expect(window.location.hash).toBe('#/board');
});
