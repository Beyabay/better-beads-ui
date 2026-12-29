import { render } from 'lit-html';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createSubscriptionIssueStores } from '../data/subscription-issue-stores.js';
import { createStore } from '../state.js';
import { UNASSIGNED } from '../utils/issue-filters.js';
import { connectFilterButton, filterBar } from './filters.js';

const ISSUES = [
  { id: 'UI-1', title: 'Launch', issue_type: 'epic', labels: ['web'] },
  { id: 'UI-2', title: 'Form', assignee: 'mia', labels: ['api'] }
];

/**
 * @param {{ filters?: any, labels?: string[], issues?: any[], count?: number }} [options]
 */
function setup({ filters, labels = [], issues = ISSUES, count = 2 } = {}) {
  document.body.innerHTML =
    '<button id="filter-btn">Filter</button><section id="m" class="route"></section>';
  const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
  const issue_stores = createSubscriptionIssueStores();
  issue_stores.register('catalog', { type: 'all-issues' });
  issue_stores
    .getStore('catalog')
    ?.applyPush({ type: 'snapshot', id: 'catalog', revision: 1, issues });
  const store = createStore({ filters, labels });
  const draw = () => render(filterBar({ store, issue_stores, count }), mount);
  store.subscribe(draw);
  draw();
  connectFilterButton(filterButton(), store);
  return { mount, store };
}

function filterButton() {
  return /** @type {HTMLElement} */ (document.getElementById('filter-btn'));
}

function panel() {
  return /** @type {HTMLDialogElement} */ (
    document.querySelector('dialog.filters')
  );
}

function note() {
  return document.querySelector('.filters-note__words')?.textContent?.trim();
}

/**
 * @param {string} title
 */
function selectOf(title) {
  return /** @type {HTMLSelectElement | null} */ (
    document.querySelector(`select[aria-label="${title}"]`)
  );
}

/**
 * @param {string} title
 * @param {string} value
 */
function pick(title, value) {
  const select = /** @type {HTMLSelectElement} */ (selectOf(title));
  select.value = value;
  select.dispatchEvent(new Event('change'));
}

/**
 * @param {string} title
 */
function optionTexts(title) {
  return Array.from(selectOf(title)?.options || []).map((o) =>
    o.textContent?.trim()
  );
}

function clearButton() {
  return /** @type {HTMLButtonElement | null} */ (
    document.querySelector('.filters__clear')
  );
}

describe('views/filters', () => {
  test('offers the labels, people and epics of the workspace', () => {
    setup({ labels: ['ops', 'web'] });

    expect(optionTexts('Filter by label')).toEqual([
      'Any label',
      'api',
      'ops',
      'web'
    ]);
    expect(optionTexts('Filter by assignee')).toEqual([
      'Anyone',
      'Unassigned',
      'mia'
    ]);
    expect(optionTexts('Filter by epic')).toEqual(['Any epic', 'Launch']);
  });

  test('leaves out a filter with nothing to pick', () => {
    setup({ issues: [] });

    expect(selectOf('Filter by label')).toBeNull();
    expect(selectOf('Filter by epic')).toBeNull();
  });

  test('keeps a picked label the workspace no longer has', () => {
    setup({ filters: { label: 'gone' } });

    expect(selectOf('Filter by label')?.value).toBe('gone');
  });

  test('narrows the view to what is picked and typed', () => {
    const { mount, store } = setup();

    pick('Filter by label', 'web');
    pick('Filter by assignee', UNASSIGNED);
    pick('Filter by epic', 'UI-1');
    const search = /** @type {HTMLInputElement} */ (
      mount.querySelector('input[type="search"]')
    );
    search.value = 'form';
    search.dispatchEvent(new Event('input'));

    expect(store.getState().filters).toMatchObject({
      label: 'web',
      assignee: UNASSIGNED,
      epic: 'UI-1',
      search: 'form'
    });
  });

  test('clears every filter, and offers that only when there is one', () => {
    const { store } = setup();
    expect(clearButton()).toBeNull();
    pick('Filter by label', 'web');

    clearButton()?.click();

    expect(store.getState().filters).toEqual(createStore().getState().filters);
    expect(selectOf('Filter by label')?.value).toBe('');
    expect(clearButton()).toBeNull();
  });

  test('shows no picked label after Clear, also when Any label was picked before', () => {
    setup();
    pick('Filter by label', 'web');
    pick('Filter by label', '');
    pick('Filter by label', 'web');

    clearButton()?.click();

    expect(selectOf('Filter by label')?.value).toBe('');
  });

  test.each([
    [0, '0 issues'],
    [1, '1 issue'],
    [2, '2 issues']
  ])('counts %d issues left', (count, text) => {
    const { mount } = setup({ count });

    expect(mount.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      text
    );
  });

  test('switches what a row shows', () => {
    const { mount, store } = setup();
    const option = Array.from(mount.querySelectorAll('label')).find(
      (el) => el.textContent?.trim() === 'Created'
    );

    option?.querySelector('input')?.click();

    expect(store.getState().display.created).toBe(true);
  });

  test('opens from the button in the header', () => {
    setup();
    expect(panel().open).toBe(false);

    filterButton().click();

    expect(panel().open).toBe(true);
  });

  test('closes on Escape, also from the search field', () => {
    setup();
    filterButton().click();

    panel()
      .querySelector('input')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      );

    expect(panel().open).toBe(false);
  });

  test('closes when the page around it is pressed', () => {
    setup();
    filterButton().click();

    panel()
      .querySelector('input')
      ?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(panel().open).toBe(true);
    panel().dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    expect(panel().open).toBe(false);
  });

  test('closes when the view changes', () => {
    const { store } = setup();
    filterButton().click();

    store.setState({ view: 'epics' });

    expect(panel().open).toBe(false);
  });

  test('says in words what the filters leave', () => {
    const { store } = setup();
    expect(note()).toBeUndefined();

    store.setState({
      filters: {
        search: 'form',
        status: ['open', 'blocked'],
        type: ['bug'],
        label: 'web',
        assignee: 'mia',
        epic: 'UI-1'
      }
    });

    expect(note()).toBe(
      'Only “form”, open or blocked, bug, labelled web, assigned to mia, in Launch'
    );
    expect(filterButton().getAttribute('aria-label')).toBe('Filter, 6 on');
  });

  test('leaves out the filters a view does not have', () => {
    const { store } = setup({
      filters: { status: ['open'], epic: 'UI-1', label: 'web' }
    });

    store.setState({ view: 'epics' });

    expect(note()).toBe('Only labelled web');
    expect(filterButton().getAttribute('aria-label')).toBe('Filter, 1 on');
  });

  test('does not say Only when closed issues are added', () => {
    setup({ filters: { status: ['all'] } });

    expect(note()).toBe('Closed ones too');
  });

  describe('in a wide window', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', () => ({ matches: true }));
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    test('has the filters in the view, without a panel to open', () => {
      const { store } = setup();

      expect(panel()).toBeNull();
      pick('Filter by label', 'web');

      expect(store.getState().filters.label).toBe('web');
    });

    test('Clear shows only while a filter is on, and takes them all off', () => {
      const { mount, store } = setup();
      const clear = () =>
        /** @type {HTMLButtonElement | null} */ (
          mount.querySelector('[aria-label="Clear the filters"]')
        );
      expect(clear()).toBeNull();
      store.setState({ filters: { label: 'web', search: 'form' } });

      clear()?.click();

      expect(store.getState().filters).toMatchObject({ label: '', search: '' });
      expect(document.activeElement).toBe(
        mount.querySelector('input[type="search"]')
      );
    });
  });
});
