import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createNewIssueDialog } from './new-issue-dialog.js';

/**
 * @param {(type: string, payload?: unknown) => Promise<unknown>} send
 * @param {string} [parent_id]
 */
function setup(send, parent_id) {
  document.body.innerHTML = '<main></main>';
  const gotoIssue = vi.fn();
  const issue_stores = {
    getStore: () => ({
      snapshot: () => EPICS
    })
  };
  const dialog = createNewIssueDialog(
    /** @type {HTMLElement} */ (document.querySelector('main')),
    send,
    { gotoIssue },
    issue_stores
  );
  dialog.open(parent_id);
  return { dialog, gotoIssue };
}

const EPICS = [{ id: 'UI-1', title: 'Launch', issue_type: 'epic' }];

/**
 * @param {string} name
 * @param {string} value
 */
function fill(name, value) {
  /** @type {HTMLInputElement} */ (
    document.querySelector(`[name="${name}"]`)
  ).value = value;
}

function submit() {
  document.querySelector('form')?.requestSubmit();
}

function isOpen() {
  return document.querySelector('dialog')?.hasAttribute('open');
}

describe('views/new-issue-dialog', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test('sends every field in one request, and opens the new issue', async () => {
    const send = vi.fn(async () => ({ created: true, id: 'UI-9' }));
    const { gotoIssue } = setup(send);
    fill('title', ' Login ');
    fill('description', 'With passkeys');
    fill('type', 'bug');
    fill('priority', '0');
    fill('parent', 'UI-1');
    fill('assignee', 'mia');
    fill('labels', 'web, , api');
    fill('due', '2026-07-01');

    submit();

    await vi.waitFor(() => expect(gotoIssue).toHaveBeenCalledWith('UI-9'));
    expect(send.mock.calls).toEqual([
      [
        'create-issue',
        {
          title: 'Login',
          description: 'With passkeys',
          type: 'bug',
          priority: 0,
          parent: 'UI-1',
          assignee: 'mia',
          labels: ['web', 'api'],
          due: '2026-07-01'
        }
      ]
    ]);
    expect(isOpen()).toBe(false);
  });

  test('asks for a title', () => {
    const send = vi.fn(async () => null);
    setup(send);

    submit();

    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'Give the issue a title'
    );
    expect(send).not.toHaveBeenCalled();
  });

  test('keeps what was typed when the issue is refused', async () => {
    setup(async () => {
      throw new Error('bd said no');
    });
    fill('title', 'Login');

    submit();

    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain(
        'bd said no'
      )
    );
    expect(isOpen()).toBe(true);
    expect(
      /** @type {HTMLInputElement} */ (document.querySelector('[name="title"]'))
        .value
    ).toBe('Login');
  });

  test('starts with the epic it was opened for', () => {
    setup(async () => null, 'UI-1');

    expect(
      /** @type {HTMLSelectElement} */ (
        document.querySelector('[name="parent"]')
      ).value
    ).toBe('UI-1');
  });

  test('keeps what was typed when it closes, unless it is cancelled', () => {
    const { dialog } = setup(vi.fn());
    const title = () =>
      /** @type {HTMLInputElement} */ (document.querySelector('#new-title'))
        .value;
    fill('title', 'Fix the kettle');

    document
      .querySelector('dialog')
      ?.dispatchEvent(new MouseEvent('mousedown'));
    expect(isOpen()).toBe(false);
    dialog.open();
    expect(title()).toBe('Fix the kettle');

    document.getElementById('btn-cancel')?.click();
    dialog.open();
    expect(title()).toBe('');
  });
});
