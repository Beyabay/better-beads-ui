import { describe, expect, test } from 'vitest';
import { createTestIssueStores } from '../test-stores.js';
import { createBoardView } from './board.js';

describe('views/board closed filter', () => {
  test('filters closed issues by timeframe and sorts by closed_at', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));

    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;

    const issues = [
      {
        id: 'C-1',
        title: 'four days',
        closed_at: new Date(now - 4 * oneDay).getTime()
      },
      {
        id: 'C-2',
        title: 'yesterday',
        closed_at: new Date(now - 1 * oneDay).getTime()
      },
      { id: 'C-3', title: 'today', closed_at: new Date(now).getTime() }
    ];
    const issueStores = createTestIssueStores();
    issueStores.storeOf('tab:board:closed').applyPush({
      type: 'snapshot',
      id: 'tab:board:closed',
      revision: 1,
      issues
    });

    const view = createBoardView(
      mount,
      async () => null,
      () => {},
      undefined,
      issueStores
    );
    await view.load();

    // Default filter: Today → only C-3 visible
    let closed_ids = Array.from(
      mount.querySelectorAll('#closed-col .board-card .mono')
    ).map((el) => el.textContent?.trim());
    expect(closed_ids).toEqual(['C-3']);

    // Change to Last 3 days → C-3 (today) and C-2 (yesterday)
    const select = /** @type {HTMLSelectElement} */ (
      mount.querySelector('#closed-filter')
    );
    select.value = '3';
    select.dispatchEvent(new Event('change', { bubbles: true }));

    closed_ids = Array.from(
      mount.querySelectorAll('#closed-col .board-card .mono')
    ).map((el) => el.textContent?.trim());
    expect(closed_ids).toEqual(['C-3', 'C-2']);

    // Change to Last 7 days → all three, sorted by closed_at desc
    select.value = '7';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    closed_ids = Array.from(
      mount.querySelectorAll('#closed-col .board-card .mono')
    ).map((el) => el.textContent?.trim());
    expect(closed_ids).toEqual(['C-3', 'C-2', 'C-1']);
  });

  test('shows an issue with a custom done status, which has no closing date', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
    const issue_stores = createTestIssueStores();
    issue_stores.storeOf('tab:board:closed').applyPush({
      type: 'snapshot',
      id: 'tab:board:closed',
      revision: 1,
      issues: [
        { id: 'C-1', status: 'closed', closed_at: Date.now() - 1000 },
        { id: 'C-2', status: 'released', updated_at: Date.now() }
      ]
    });

    const view = createBoardView(
      mount,
      async () => null,
      () => {},
      undefined,
      issue_stores
    );
    await view.load();

    expect(
      Array.from(mount.querySelectorAll('#closed-col .board-card'), (card) =>
        card.getAttribute('data-issue-id')
      )
    ).toEqual(['C-2', 'C-1']);
  });
});
