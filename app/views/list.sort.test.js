import { beforeEach, describe, expect, test } from 'vitest';
import { SORT_COLUMNS } from '../data/sort.js';
import { createStore } from '../state.js';
import { createTestIssueStores } from '../test-stores.js';
import { createListView } from './list.js';

/**
 * Mount a list view over the given issues.
 *
 * @param {any[]} issues - Issues delivered as the initial snapshot.
 * @param {any} [store] - Optional state store double.
 * @param {(hash: string) => void} [navigate] - Optional navigation double.
 */
async function mountList(issues, store, navigate = undefined) {
  document.body.innerHTML = '<aside id="mount" class="panel"></aside>';
  const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
  const issue_stores = createTestIssueStores();
  issue_stores
    .storeOf('tab:issues')
    .applyPush({ type: 'snapshot', id: 'tab:issues', revision: 1, issues });
  const view = createListView(
    mount,
    async () => [],
    navigate,
    store,
    issue_stores
  );
  await view.load();
  return { mount, view };
}

/**
 * Ids of the rendered rows, top to bottom.
 *
 * @param {HTMLElement} mount
 * @returns {string[]}
 */
function rowIds(mount) {
  return Array.from(mount.querySelectorAll('tr.issue-row')).map(
    (el) => el.getAttribute('data-issue-id') || ''
  );
}

/**
 * The header cell of a column, found by its label.
 *
 * @param {HTMLElement} mount
 * @param {string} label
 * @returns {HTMLTableCellElement}
 */
function header(mount, label) {
  const th = Array.from(mount.querySelectorAll('thead th')).find((el) =>
    (el.textContent || '').trim().startsWith(label)
  );
  return /** @type {HTMLTableCellElement} */ (th);
}

/**
 * @param {HTMLElement} mount
 */
function sortSelect(mount) {
  return /** @type {HTMLSelectElement} */ (
    mount.querySelector('select[aria-label="Sort by"]')
  );
}

/**
 * Pick what the list is sorted by.
 *
 * @param {HTMLElement} mount
 * @param {string} column
 */
function sortBy(mount, column) {
  const select = sortSelect(mount);
  select.value = column;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * @param {HTMLElement} mount
 */
function turnAround(mount) {
  /** @type {HTMLButtonElement} */ (
    mount.querySelector('[aria-label="Turn the order around"]')
  ).click();
}

const ISSUES = [
  { id: 'UI-1', title: 'Beta', status: 'open', priority: 1, created_at: 1 },
  { id: 'UI-2', title: 'alpha', status: 'closed', priority: 0, closed_at: 5 },
  { id: 'UI-3', title: 'Gamma', status: 'blocked', priority: 2, created_at: 2 }
];

describe('views/list: sorting', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test('without a sort the list keeps its default order and no header is marked', async () => {
    const { mount } = await mountList(ISSUES);

    expect(rowIds(mount)).toEqual(['UI-2', 'UI-1', 'UI-3']);
    for (const th of Array.from(mount.querySelectorAll('thead th'))) {
      expect(th.getAttribute('aria-sort')).toBe('none');
    }
  });

  test('sorts by what is picked, and turns the order around', async () => {
    const { mount } = await mountList(ISSUES);

    sortBy(mount, 'title');
    expect(rowIds(mount)).toEqual(['UI-2', 'UI-1', 'UI-3']);
    expect(header(mount, 'Title').getAttribute('aria-sort')).toBe('ascending');

    turnAround(mount);
    expect(rowIds(mount)).toEqual(['UI-3', 'UI-1', 'UI-2']);
    expect(header(mount, 'Title').getAttribute('aria-sort')).toBe('descending');

    sortBy(mount, 'priority');
    expect(rowIds(mount)).toEqual(['UI-2', 'UI-1', 'UI-3']);
    expect(header(mount, 'Title').getAttribute('aria-sort')).toBe('none');
  });

  test('picking another column starts it in its usual order', async () => {
    const { mount } = await mountList(ISSUES);

    sortBy(mount, 'title');
    turnAround(mount);
    sortBy(mount, 'status');

    expect(rowIds(mount)).toEqual(['UI-1', 'UI-3', 'UI-2']);
    expect(header(mount, 'Status').getAttribute('aria-sort')).toBe('ascending');
    expect(header(mount, 'Title').getAttribute('aria-sort')).toBe('none');
  });

  test('turns the default order around', async () => {
    const { mount } = await mountList(ISSUES);

    turnAround(mount);

    expect(rowIds(mount)).toEqual(['UI-3', 'UI-1', 'UI-2']);
  });

  test('offers every column to sort by', async () => {
    const { mount } = await mountList(ISSUES);

    const columns = Array.from(sortSelect(mount).options, (o) => o.value);

    expect(columns.sort()).toEqual([...SORT_COLUMNS].sort());
  });

  test('names every cell of a row in the header', async () => {
    const { mount } = await mountList(ISSUES);

    const labels = Array.from(mount.querySelectorAll('thead th')).map((th) =>
      (th.textContent || '').trim()
    );

    expect(labels).toEqual([
      'Status',
      'Title',
      'ID',
      'Priority',
      'Type',
      'Details',
      'Assignee'
    ]);
    expect(mount.querySelector('tbody tr')?.children).toHaveLength(7);
  });

  test('says when each issue changed while the list is sorted by that', async () => {
    const { mount } = await mountList([
      { id: 'UI-1', title: 'Old', updated_at: Date.now() - 7_200_000 },
      { id: 'UI-2', title: 'New', updated_at: Date.now() - 3_600_000 }
    ]);
    const table = mount.querySelector('tbody');
    expect(table?.textContent).not.toContain('changed');

    sortBy(mount, 'updated');

    expect(rowIds(mount)).toEqual(['UI-2', 'UI-1']);
    expect(table?.textContent).toContain('changed 2h ago');
  });

  test('the sort survives a reload', async () => {
    const first = await mountList(ISSUES);
    turnAround(first.mount);
    first.view.destroy();

    const { mount } = await mountList(ISSUES);

    expect(rowIds(mount)).toEqual(['UI-3', 'UI-1', 'UI-2']);
    expect(header(mount, 'Priority').getAttribute('aria-sort')).toBe(
      'descending'
    );
  });

  test('a stored sort that makes no sense is ignored', async () => {
    window.localStorage.setItem(
      'beads-ui.list-sort',
      JSON.stringify({ column: 'nonsense', direction: 'sideways' })
    );

    const { mount } = await mountList(ISSUES);

    expect(rowIds(mount)).toEqual(['UI-2', 'UI-1', 'UI-3']);
  });

  test('the closed list keeps newest closed first until an order is picked', async () => {
    const closed = [
      { id: 'C-1', title: 'Ant', status: 'closed', closed_at: 1 },
      { id: 'C-2', title: 'Zed', status: 'closed', closed_at: 3 },
      { id: 'C-3', title: 'Moth', status: 'closed', closed_at: 2 }
    ];
    const store = createStore({ filters: { status: ['closed'] } });
    const { mount } = await mountList(closed, store);

    expect(rowIds(mount)).toEqual(['C-2', 'C-3', 'C-1']);

    sortBy(mount, 'title');
    expect(rowIds(mount)).toEqual(['C-1', 'C-3', 'C-2']);
  });

  test('the sort applies to the filtered rows', async () => {
    const store = createStore({ filters: { search: 'a' } });
    const { mount } = await mountList(ISSUES, store);

    sortBy(mount, 'title');
    turnAround(mount);

    // "Beta", "alpha" and "Gamma" all contain an "a".
    expect(rowIds(mount)).toEqual(['UI-3', 'UI-1', 'UI-2']);
  });

  test('the list is counted only once it has arrived', async () => {
    document.body.innerHTML = '<aside id="mount" class="panel"></aside>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
    const issue_stores = createTestIssueStores();
    const issues = issue_stores.storeOf('tab:issues');
    const view = createListView(
      mount,
      async () => [],
      undefined,
      undefined,
      issue_stores
    );
    await view.load();
    const title = () =>
      mount.querySelector('h2')?.textContent?.replace(/\s+/g, ' ').trim();
    expect(title()).toBe('Issues');

    issues.applyPush({
      type: 'snapshot',
      id: 'tab:issues',
      revision: 1,
      issues: ISSUES
    });
    await view.load();
    expect(title()).toBe('Issues 3');
  });
});
