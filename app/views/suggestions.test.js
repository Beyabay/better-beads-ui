import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createSubscriptionIssueStores } from '../data/subscription-issue-stores.js';
import { connectSuggestions } from './suggestions.js';

const ISSUES = [
  { id: 'UI-1', title: 'Launch', assignee: 'mia', labels: ['web', 'api'] },
  { id: 'UI-2', title: 'Form', assignee: 'mark', labels: ['web'] }
];

const save = vi.fn();

/**
 * @param {'labels' | 'assignees' | 'issues'} kind
 */
function field(kind) {
  document.body.innerHTML = `<input data-suggest="${kind}" />`;
  const input = /** @type {HTMLInputElement} */ (
    document.querySelector('input')
  );
  input.addEventListener('keydown', (ev) => save(ev.key));
  input.focus();
  return input;
}

/**
 * @param {HTMLInputElement} input
 * @param {string} text
 */
function type(input, text) {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * @param {HTMLInputElement} input
 * @param {string[]} keys
 */
function press(input, ...keys) {
  for (const key of keys) {
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    );
  }
}

function options() {
  return Array.from(document.querySelectorAll('[role="option"]'), (it) =>
    it.textContent?.trim()
  );
}

describe('views/suggestions', () => {
  beforeAll(() => {
    const issue_stores = createSubscriptionIssueStores();
    issue_stores.register('catalog', { type: 'all-issues' });
    issue_stores.getStore('catalog')?.applyPush({
      type: 'snapshot',
      id: 'catalog',
      revision: 1,
      issues: ISSUES
    });
    connectSuggestions(issue_stores);
  });

  beforeEach(() => {
    save.mockClear();
  });

  test('offers every name at once, and fewer while somebody types', () => {
    const input = field('assignees');
    expect(options()).toEqual(['mark', 'mia']);

    type(input, 'mi');

    expect(options()).toEqual(['mia']);
  });

  test('Enter takes the name that is picked and does not save yet', () => {
    const input = field('assignees');

    press(input, 'ArrowDown', 'ArrowDown', 'Enter');

    expect(input.value).toBe('mia');
    expect(options()).toEqual([]);
    expect(save).not.toHaveBeenCalled();
  });

  test('Enter saves what is typed when no name is picked', () => {
    const input = field('assignees');
    type(input, 'm');

    press(input, 'Enter');

    expect(save).toHaveBeenCalledWith('Enter');
  });

  test('the first Escape closes the list, the second one leaves the field', () => {
    const input = field('assignees');

    press(input, 'Escape');
    expect(options()).toEqual([]);
    expect(save).not.toHaveBeenCalled();

    press(input, 'Escape');
    expect(save).toHaveBeenCalledWith('Escape');
  });

  test('adds a label to the ones before the comma, and offers none twice', () => {
    const input = field('labels');
    type(input, 'web, ');
    expect(options()).toEqual(['api']);

    /** @type {HTMLElement} */ (
      document.querySelector('[role="option"]')
    ).click();

    expect(input.value).toBe('web, api');
  });

  test('finds an issue by its title and fills in its id', () => {
    const input = field('issues');
    expect(options()).toEqual([]);
    type(input, 'laun');

    /** @type {HTMLElement} */ (
      document.querySelector('[role="option"]')
    ).click();

    expect(input.value).toBe('UI-1');
  });
});
