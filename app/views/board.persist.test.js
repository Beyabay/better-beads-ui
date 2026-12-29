import { describe, expect, test } from 'vitest';
import { createStore } from '../state.js';
import { createTestIssueStores } from '../test-stores.js';
import { createBoardView } from './board.js';

describe('views/board persisted closed filter via store', () => {
  test('applies persisted closed_filter and updates store on change', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));

    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;

    const issues = [
      { id: 'A', closed_at: new Date(now - 8 * oneDay).getTime() },
      { id: 'B', closed_at: new Date(now - 2 * oneDay).getTime() },
      { id: 'C', closed_at: new Date(now).getTime() }
    ];
    const issueStores = createTestIssueStores();
    issueStores.storeOf('tab:board:closed').applyPush({
      type: 'snapshot',
      id: 'tab:board:closed',
      revision: 1,
      issues
    });

    const store = createStore({
      view: 'board',
      board: { closed_filter: '7' }
    });

    const view = createBoardView(
      mount,
      async () => null,
      () => {},
      store,
      issueStores
    );
    await view.load();

    // With persisted '7' days, B and C visible (A is 8 days old)
    let closed_ids = Array.from(
      mount.querySelectorAll('#closed-col .board-card')
    ).map((el) => el.getAttribute('data-issue-id'));
    expect(closed_ids).toEqual(['C', 'B']);

    // Select reflects persisted value
    const select = /** @type {HTMLSelectElement} */ (
      mount.querySelector('#closed-filter')
    );
    expect(select.value).toBe('7');

    // Change to '3' and ensure store updates
    select.value = '3';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(store.getState().board.closed_filter).toBe('3');

    // Now still B and C visible (both within 3 days)
    closed_ids = Array.from(
      mount.querySelectorAll('#closed-col .board-card')
    ).map((el) => el.getAttribute('data-issue-id'));
    expect(closed_ids).toEqual(['C', 'B']);
  });
});
