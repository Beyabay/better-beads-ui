import { describe, expect, test } from 'vitest';
import { createSubscriptionIssueStore } from '../data/subscription-issue-store.js';
import { createStore } from '../state.js';
import { createListView } from './list.js';

/**
 * Read the labels of a group inside the status dropdown.
 *
 * @param {HTMLElement} mount - The container element.
 * @param {string} group - `scope` or `status`.
 * @returns {string[]}
 */
function groupLabels(mount, group) {
  const dropdown = mount.querySelectorAll('.filter-dropdown')[0];
  return Array.from(
    dropdown.querySelectorAll(`.filter-dropdown__option--${group}`)
  ).map((el) => (el.textContent || '').trim());
}

/**
 * Click the scope radio with the given label.
 *
 * @param {HTMLElement} mount - The container element.
 * @param {string} label - Visible label of the radio.
 */
function selectScope(mount, label) {
  const dropdown = mount.querySelectorAll('.filter-dropdown')[0];
  const option = Array.from(
    dropdown.querySelectorAll('.filter-dropdown__option--scope')
  ).find((opt) => (opt.textContent || '').trim().startsWith(label));
  const radio = /** @type {HTMLInputElement} */ (
    option?.querySelector('input[type="radio"]')
  );
  radio.click();
}

/**
 * Click the status checkbox with the given label.
 *
 * @param {HTMLElement} mount - The container element.
 * @param {string} label - Visible label of the checkbox.
 */
function toggleStatus(mount, label) {
  const dropdown = mount.querySelectorAll('.filter-dropdown')[0];
  const option = Array.from(
    dropdown.querySelectorAll('.filter-dropdown__option--status')
  ).find((opt) => (opt.textContent || '').trim() === label);
  const checkbox = /** @type {HTMLInputElement} */ (
    option?.querySelector('input[type="checkbox"]')
  );
  checkbox.click();
}

/**
 * Read the status checkbox with the given label.
 *
 * @param {HTMLElement} mount - The container element.
 * @param {string} label - Visible label of the checkbox.
 * @returns {HTMLInputElement}
 */
function statusCheckbox(mount, label) {
  const dropdown = mount.querySelectorAll('.filter-dropdown')[0];
  const option = Array.from(
    dropdown.querySelectorAll('.filter-dropdown__option--status')
  ).find((opt) => (opt.textContent || '').trim() === label);
  return /** @type {HTMLInputElement} */ (
    option?.querySelector('input[type="checkbox"]')
  );
}

/**
 * Read the scope radio with the given label.
 *
 * @param {HTMLElement} mount - The container element.
 * @param {string} label - Visible label of the radio.
 * @returns {HTMLInputElement}
 */
function scopeRadio(mount, label) {
  const dropdown = mount.querySelectorAll('.filter-dropdown')[0];
  const option = Array.from(
    dropdown.querySelectorAll('.filter-dropdown__option--scope')
  ).find((opt) => (opt.textContent || '').trim().startsWith(label));
  return /** @type {HTMLInputElement} */ (
    option?.querySelector('input[type="radio"]')
  );
}

function createTestIssueStores() {
  /** @type {Map<string, any>} */
  const stores = new Map();
  /** @type {Set<() => void>} */
  const listeners = new Set();

  /**
   * @param {string} id
   * @returns {any}
   */
  function getStore(id) {
    let s = stores.get(id);
    if (!s) {
      s = createSubscriptionIssueStore(id);
      stores.set(id, s);
      s.subscribe(() => {
        for (const fn of Array.from(listeners)) {
          try {
            fn();
          } catch {
            /* ignore */
          }
        }
      });
    }
    return s;
  }

  return {
    getStore,
    /** @param {string} id */
    snapshotFor(id) {
      return getStore(id).snapshot().slice();
    },
    /** @param {() => void} fn */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
}

/**
 * Mount a list view over the given issues.
 *
 * @param {any[]} issues - Issues delivered as the initial snapshot.
 * @param {ReturnType<typeof createStore>} [store]
 */
async function mountList(issues, store) {
  document.body.innerHTML = '<aside id="mount" class="panel"></aside>';
  const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
  const issue_stores = createTestIssueStores();
  issue_stores.getStore('tab:issues').applyPush({
    type: 'snapshot',
    id: 'tab:issues',
    revision: 1,
    issues
  });
  const view = createListView(
    mount,
    async () => [],
    undefined,
    store,
    issue_stores
  );
  await view.load();
  return { mount, view, issue_stores };
}

/**
 * Ids of the currently rendered rows.
 *
 * @param {HTMLElement} mount - The container element.
 * @returns {string[]}
 */
function rowIds(mount) {
  return Array.from(mount.querySelectorAll('tr.issue-row')).map(
    (el) => el.getAttribute('data-issue-id') || ''
  );
}

const ISSUES = [
  { id: 'UI-1', title: 'Alpha', status: 'open', priority: 1 },
  { id: 'UI-2', title: 'Beta', status: 'blocked', priority: 2 },
  { id: 'UI-3', title: 'Gamma', status: 'in_progress', priority: 3 }
];

describe('views/list — status scope vs status filters', () => {
  test('offers Ready as a scope, not as a status', async () => {
    const { mount } = await mountList(ISSUES);

    expect(groupLabels(mount, 'scope')).toEqual([
      expect.stringContaining('Open work'),
      expect.stringContaining('Ready to start'),
      expect.stringContaining('Everything')
    ]);
    expect(groupLabels(mount, 'status')).toEqual([
      'Open',
      'In progress',
      'Blocked',
      'Deferred',
      'Closed',
      'Pinned'
    ]);
  });

  test('picking a status leaves the Ready scope', async () => {
    const store = createStore();
    const { mount } = await mountList(ISSUES, store);

    selectScope(mount, 'Ready to start');
    toggleStatus(mount, 'Open');

    expect(store.getState().filters.status).toEqual(['open']);
    expect(scopeRadio(mount, 'Ready to start').checked).toBe(false);
    expect(rowIds(mount)).toEqual(['UI-1']);
  });

  test('taking out the last status goes back to the open work', async () => {
    const store = createStore();
    const { mount } = await mountList(ISSUES, store);

    toggleStatus(mount, 'Open');
    toggleStatus(mount, 'Open');

    expect(scopeRadio(mount, 'Open work').checked).toBe(true);
    expect(rowIds(mount)).toEqual(['UI-1', 'UI-2', 'UI-3']);
  });

  test('selecting the Ready scope clears the stored statuses', async () => {
    const store = createStore();
    const { mount } = await mountList(ISSUES, store);

    toggleStatus(mount, 'Open');
    toggleStatus(mount, 'Blocked');
    selectScope(mount, 'Ready to start');

    expect(store.getState().filters.status).toEqual(['ready']);
    expect(statusCheckbox(mount, 'Open').checked).toBe(false);
    expect(statusCheckbox(mount, 'Blocked').checked).toBe(false);
  });

  test('renders the union of several selected statuses', async () => {
    const { mount } = await mountList(ISSUES);

    toggleStatus(mount, 'Open');
    toggleStatus(mount, 'Blocked');

    expect(rowIds(mount)).toEqual(['UI-1', 'UI-2']);
  });

  test('drops the Ready scope from a mixed persisted selection', async () => {
    const store = createStore({ filters: { status: ['ready', 'blocked'] } });

    const { mount } = await mountList(ISSUES, store);

    expect(rowIds(mount)).toEqual(['UI-2']);
    expect(scopeRadio(mount, 'Ready to start').checked).toBe(false);
    expect(statusCheckbox(mount, 'Blocked').checked).toBe(true);
  });
});
