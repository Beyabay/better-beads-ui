import { render } from 'lit-html';
import { describe, expect, test, vi } from 'vitest';
import { createSubscriptionIssueStores } from '../data/subscription-issue-stores.js';
import { createStore } from '../state.js';
import { UNASSIGNED } from '../utils/issue-filters.js';
import { filterBar } from './filters.js';

const ISSUES = [
  { id: 'UI-1', title: 'Launch', issue_type: 'epic', labels: ['web'] },
  { id: 'UI-2', title: 'Form', assignee: 'mia', labels: ['api'] }
];

/**
 * @param {{ filters?: any, labels?: string[], issues?: any[], count?: number }} [options]
 */
function setup({ filters, labels = [], issues = ISSUES, count = 2 } = {}) {
  document.body.innerHTML = '<div id="m"></div><button id="out"></button>';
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
  return { mount, store };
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

  test('closes an open menu on Escape, and gives the focus back', () => {
    const { mount } = setup();
    const menu = /** @type {HTMLDetailsElement} */ (
      mount.querySelector('details')
    );
    menu.open = true;
    const box = /** @type {HTMLElement} */ (menu.querySelector('input'));
    box.focus();

    box.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );

    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(menu.querySelector('summary'));
  });

  test('closes an open menu when the page around it is pressed', () => {
    const { mount } = setup();
    const menu = /** @type {HTMLDetailsElement} */ (
      mount.querySelector('details')
    );
    menu.open = true;

    menu
      .querySelector('input')
      ?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(menu.open).toBe(true);
    document
      .getElementById('out')
      ?.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(menu.open).toBe(false);
  });

  test('unfolds the filters on a phone', () => {
    const { mount } = setup();
    const toggle = /** @type {HTMLButtonElement} */ (
      mount.querySelector('.filters__toggle')
    );
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    toggle.click();

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  test('scrolls a menu that is higher than the room below it', () => {
    const { mount } = setup();
    mount.id = 'app';
    mount.style.paddingBottom = '56px';
    const menu = /** @type {HTMLDetailsElement} */ (
      mount.querySelector('details.menu')
    );
    const panel = /** @type {HTMLElement} */ (
      menu.querySelector('.menu__panel')
    );
    /**
     * @param {HTMLElement} element
     * @param {Partial<DOMRect>} rect
     */
    const place = (element, rect) =>
      vi
        .spyOn(element, 'getBoundingClientRect')
        .mockReturnValue(/** @type {DOMRect} */ (rect));
    place(mount, { bottom: 553 });
    place(panel, { top: 200 });
    menu.open = true;

    menu.dispatchEvent(new Event('toggle'));

    expect(panel.style.overflowY).toBe('auto');
    expect(parseInt(panel.style.maxHeight)).toBeLessThanOrEqual(297);
    expect(parseInt(panel.style.maxHeight)).toBeGreaterThan(280);

    place(panel, { top: 480 });
    menu.dispatchEvent(new Event('toggle'));

    expect(panel.style.maxHeight).toBe('160px');
  });
});
