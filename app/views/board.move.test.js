import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createSubscriptionIssueStores } from '../data/subscription-issue-stores.js';
import { listsFor } from '../data/view-lists.js';
import { createBoardView } from './board.js';

const ISSUE = { id: 'UI-1', title: 'Login', status: 'open', priority: 1 };

/**
 * Mount a board with one issue in the Ready lane.
 *
 * @param {(type: string, payload: unknown) => Promise<unknown>} transport
 * @param {Record<string, unknown>} [fields]
 * @param {string} [list] - The list the issue is in.
 */
async function setup(transport, fields = {}, list = 'tab:board:ready') {
  document.body.innerHTML = '<div id="m"></div>';
  const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
  const issue_stores = createSubscriptionIssueStores();
  for (const id of Object.keys(listsFor({ view: 'board', filters: {} }))) {
    issue_stores.register(id);
    issue_stores.getStore(id)?.applyPush({
      type: 'snapshot',
      id,
      revision: 1,
      issues: id === list ? [{ ...ISSUE, ...fields }] : []
    });
  }
  const goto_issue = vi.fn();
  const view = createBoardView(
    mount,
    transport,
    goto_issue,
    undefined,
    issue_stores
  );
  await view.load();
  return { mount, goto_issue };
}

function moveSelect() {
  return /** @type {HTMLSelectElement} */ (
    document.querySelector('select[aria-label="Move UI-1 to another column"]')
  );
}

/**
 * @param {string} column
 */
function moveTo(column) {
  const select = moveSelect();
  const option = Array.from(select.options).find(
    (o) => o.textContent?.trim() === column
  );
  select.value = option?.value || '';
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function toastText() {
  return document.querySelector('.toast')?.textContent;
}

describe('views/board: move an issue without dragging', () => {
  test('starts on the column the issue is in', async () => {
    await setup(async () => null);

    expect(moveSelect().selectedOptions[0].textContent?.trim()).toBe('Ready');
  });

  test('sets the status of the picked column', async () => {
    const transport = vi.fn(async () => null);
    const { goto_issue } = await setup(transport);

    moveSelect().click();
    moveTo('In progress');

    expect(transport).toHaveBeenCalledWith('update-status', {
      id: 'UI-1',
      status: 'in_progress'
    });
    expect(goto_issue).not.toHaveBeenCalled();
  });

  test('does not take an issue away from an agent that holds it', async () => {
    const transport = vi.fn(async () => null);
    await setup(transport, {
      metadata: {
        lease_holder: 'agent-7',
        lease_expires_at: new Date(Date.now() + 600_000).toISOString()
      }
    });

    moveTo('Closed');

    expect(transport).not.toHaveBeenCalled();
    expect(toastText()).toContain('agent-7');
  });

  test('shows the column the issue is still in after a failed move', async () => {
    await setup(async () => {
      throw new Error('boom');
    });

    moveTo('Closed');

    await vi.waitFor(() => expect(toastText()).toContain('boom'));
    expect(moveSelect().selectedOptions[0].textContent?.trim()).toBe('Ready');
  });
});

describe('views/board: lane tabs', () => {
  const scrolled = vi.fn((/** @type {string} */ id) => id);

  beforeEach(() => {
    scrolled.mockClear();
    Element.prototype.scrollIntoView = function scrollIntoView() {
      scrolled(this.id);
    };
  });

  test('names every column with its number of issues', async () => {
    const { mount } = await setup(async () => null);

    const tabs = Array.from(mount.querySelectorAll('.lane-tab')).map((el) =>
      el.textContent?.replace(/\s+/g, ' ').trim()
    );

    expect(tabs).toEqual(['Blocked 0', 'Ready 1', 'In progress 0', 'Closed 0']);
  });

  test('goes to the column of the tab', async () => {
    const { mount } = await setup(async () => null);
    const tab = Array.from(
      /** @type {NodeListOf<HTMLElement>} */ (
        mount.querySelectorAll('.lane-tab')
      )
    ).find((el) => el.textContent?.includes('In progress'));

    tab?.click();

    expect(scrolled).toHaveBeenCalledWith('in-progress-col');
  });

  test('says what still blocks an issue that is moved to Ready', async () => {
    const transport = vi.fn(async () => null);
    await setup(transport, { blocked_by: ['UI-7'] }, 'tab:board:blocked');

    moveTo('Ready');

    await vi.waitFor(() =>
      expect(toastText()).toBe('UI-1 stays in Blocked: it waits for UI-7')
    );
    expect(transport).not.toHaveBeenCalled();
    expect(moveSelect().selectedOptions[0].textContent?.trim()).toBe('Blocked');
  });
});
