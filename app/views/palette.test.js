import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createSubscriptionIssueStores } from '../data/subscription-issue-stores.js';
import { createPalette, scoreIssue } from './palette.js';

const proto = /** @type {any} */ (HTMLDialogElement.prototype);
if (typeof proto.showModal !== 'function') {
  proto.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  proto.close = function close() {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

const OPEN_ISSUES = [
  { id: 'UI-1', title: 'Fix login', status: 'open', issue_type: 'bug' },
  { id: 'UI-2', title: 'Login page', status: 'open', issue_type: 'task' }
];
const CLOSED_ISSUE = { id: 'UI-3', title: 'Old login', status: 'closed' };

function setup() {
  document.body.innerHTML = '<main></main>';
  const issue_stores = createSubscriptionIssueStores();
  issue_stores.register('catalog', { type: 'all-issues' });
  issue_stores.getStore('catalog')?.applyPush({
    type: 'snapshot',
    id: 'catalog',
    revision: 1,
    issues: OPEN_ISSUES
  });
  const unsubscribe = vi.fn(async () => {});
  const subscribeList = vi.fn(
    /** @type {(id: string, spec: unknown) => Promise<() => Promise<void>>} */ (
      async () => unsubscribe
    )
  );
  const gotoIssue = vi.fn();
  const create = vi.fn();
  const palette = createPalette(
    /** @type {HTMLElement} */ (document.querySelector('main')),
    {
      issue_stores,
      subscribeList,
      gotoIssue,
      getCommands: () => [
        { title: 'New issue', glyph: 'plus', run: create },
        { title: 'Go to Board', glyph: 'board', run: () => {} }
      ]
    }
  );
  palette.open();
  return { issue_stores, subscribeList, unsubscribe, gotoIssue, create };
}

function input() {
  return /** @type {HTMLInputElement} */ (document.querySelector('input'));
}

/**
 * @param {string} text
 */
function type(text) {
  input().value = text;
  input().dispatchEvent(new Event('input'));
}

/**
 * @param {string} key
 */
function press(key) {
  const ev = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true
  });
  input().dispatchEvent(ev);
  return ev;
}

function titles() {
  return Array.from(document.querySelectorAll('.palette__title')).map(
    (el) => el.textContent
  );
}

function activeTitle() {
  return document.querySelector('[aria-selected="true"] .palette__title')
    ?.textContent;
}

function isOpen() {
  return document.querySelector('dialog')?.hasAttribute('open');
}

describe('views/palette: scoreIssue', () => {
  test('ranks an id, then a word start, then a part, then other fields', () => {
    const issues = [
      { id: 'UI-9', title: 'Other', labels: ['12'] },
      { id: 'UI-120', title: 'Other' },
      { id: 'UI-8', title: 'Ship 12 things' },
      { id: 'UI-12', title: 'Other' }
    ];

    const ranked = issues
      .map((issue) => ({ id: issue.id, score: scoreIssue(issue, ['12']) }))
      .sort((a, b) => Number(a.score) - Number(b.score))
      .map((it) => it.id);

    expect(ranked).toEqual(['UI-12', 'UI-8', 'UI-120', 'UI-9']);
  });

  test('ranks finished work below open work', () => {
    const open = scoreIssue({ id: 'A', title: 'a login' }, ['login']);
    const closed = scoreIssue({ id: 'B', title: 'login', status: 'closed' }, [
      'login'
    ]);

    expect(Number(closed)).toBeGreaterThan(Number(open));
  });

  test('needs every word', () => {
    const issue = { id: 'A', title: 'Fix login', assignee: 'mia' };

    expect(scoreIssue(issue, ['login', 'mia'])).not.toBeNull();
    expect(scoreIssue(issue, ['login', 'ben'])).toBeNull();
  });
});

describe('views/palette', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {};
  });

  test('offers the commands before anything is typed', () => {
    setup();

    expect(document.activeElement).toBe(input());
    expect(titles()).toEqual(['New issue', 'Go to Board']);
  });

  test('finds open issues at once, and closed ones when the full list arrives', async () => {
    const { issue_stores, subscribeList } = setup();
    type('login');
    expect(titles()).toEqual(['Fix login', 'Login page']);

    expect(subscribeList).toHaveBeenCalledWith('palette-issues', {
      type: 'all-issues',
      params: { closed: true }
    });
    issue_stores.getStore('palette-issues')?.applyPush({
      type: 'snapshot',
      id: 'palette-issues',
      revision: 1,
      issues: [CLOSED_ISSUE, ...OPEN_ISSUES]
    });

    await vi.waitFor(() =>
      expect(titles()).toEqual(['Fix login', 'Login page', 'Old login'])
    );
  });

  test('moves with the arrows, stops at the ends, and opens with Enter', () => {
    const { gotoIssue } = setup();
    type('login');

    press('ArrowUp');
    expect(activeTitle()).toBe('Fix login');
    press('ArrowDown');
    press('ArrowDown');
    expect(activeTitle()).toBe('Login page');
    press('Enter');

    expect(gotoIssue).toHaveBeenCalledWith('UI-2');
    expect(isOpen()).toBe(false);
  });

  test('goes back to the best result when the search changes', () => {
    setup();
    press('ArrowDown');

    type('login');

    expect(activeTitle()).toBe('Fix login');
  });

  test('runs a command', () => {
    const { create } = setup();
    type('new');

    press('Enter');

    expect(create).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(false);
  });

  test('says so when nothing fits', () => {
    setup();

    type('zzz');

    expect(document.querySelector('[role="status"]')?.textContent).toContain(
      'No issue has these words'
    );
    expect(() => press('Enter')).not.toThrow();
  });

  test('closes on the first Escape, also with text in the field', async () => {
    const { unsubscribe } = setup();
    type('login');

    const ev = press('Escape');

    expect(isOpen()).toBe(false);
    expect(ev.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(1));
  });
});
