import { beforeEach, describe, expect, test, vi } from 'vitest';
import { CATALOG_ID } from '../data/catalog.js';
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
  return { mount, goto_issue, issue_stores };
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

  test('keeps the keyboard on the issue when its card goes to another column', async () => {
    let refuse = () => {};
    await setup(
      () =>
        new Promise((_, reject) => {
          refuse = () => reject(new Error('boom'));
        })
    );
    moveSelect().focus();

    moveTo('Closed');
    expect(document.querySelector('#closed-col select')).not.toBeNull();
    expect(document.activeElement).toBe(moveSelect());

    refuse();
    await vi.waitFor(() => expect(toastText()).toContain('boom'));
    expect(moveSelect().closest('section')?.id).toBe('ready-col');
    expect(document.activeElement).toBe(moveSelect());
  });
});

describe('views/board: a card that was just moved', () => {
  /**
   * @param {string} column
   */
  const idsIn = (column) =>
    Array.from(document.querySelectorAll(`#${column} .board-card`), (el) =>
      el.getAttribute('data-issue-id')
    );

  test('is in its new lane before the server answers', async () => {
    await setup(() => new Promise(() => {}));

    moveTo('In progress');

    expect(idsIn('in-progress-col')).toEqual(['UI-1']);
    expect(idsIn('ready-col')).toEqual([]);
  });

  test('is in one lane, with the focus, while the lists of the server arrive', async () => {
    const { mount, issue_stores } = await setup(async () => null);
    const moved = { ...ISSUE, status: 'in_progress' };
    moveSelect().focus();
    moveTo('In progress');

    issue_stores.getStore(CATALOG_ID)?.applyPush({
      type: 'snapshot',
      id: CATALOG_ID,
      revision: 2,
      issues: [{ ...moved, id: 'UI-0', priority: 0 }, moved]
    });

    await vi.waitFor(() =>
      expect(mount.querySelector('[data-issue-id="UI-0"]')).not.toBeNull()
    );
    expect(mount.querySelectorAll('[data-issue-id="UI-1"]').length).toBe(1);
    expect(document.activeElement).toBe(moveSelect());
  });

  test('goes back when the server refuses', async () => {
    await setup(async () => {
      throw new Error('boom');
    });

    moveTo('In progress');

    await vi.waitFor(() => expect(idsIn('ready-col')).toEqual(['UI-1']));
    expect(idsIn('in-progress-col')).toEqual([]);
  });

  test('stays in Blocked too while it waits for another issue', async () => {
    await setup(
      () => new Promise(() => {}),
      { blocked_by: ['UI-7'] },
      'tab:board:blocked'
    );

    moveTo('In progress');

    expect(idsIn('in-progress-col')).toEqual(['UI-1']);
    expect(idsIn('blocked-col')).toEqual(['UI-1']);
  });
});

describe('views/board: empty lanes', () => {
  test('has one Froggor, however many lanes are empty', async () => {
    const { mount } = await setup(async () => null);

    expect(mount.querySelectorAll('.froggor')).toHaveLength(1);
    expect(mount.querySelector('#blocked-col .froggor')).not.toBeNull();
    expect(mount.querySelector('#in-progress-col')?.textContent).toContain(
      'Nothing in progress'
    );
  });

  test('Froggor waits with an open mouth and swallows a dropped card', async () => {
    vi.useFakeTimers();
    const transport = vi.fn(async () => null);
    const { mount } = await setup(transport);
    const lane = /** @type {HTMLElement} */ (
      mount.querySelector('#blocked-col')
    );
    const picture = () =>
      mount
        .querySelector('.froggor')
        ?.getAttribute('src')
        ?.replace(/.*\/|\.svg.*/g, '');
    const drag = (
      /** @type {string} */ type,
      /** @type {Element | null} */ over
    ) =>
      over?.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          dataTransfer: { getData: () => 'UI-1' }
        })
      );

    expect(picture()).toBe('sleep');
    drag('dragover', lane);
    expect(picture()).toBe('wait');
    drag('dragover', mount.querySelector('#ready-col'));
    expect(picture()).toBe('wait-over');
    drag('dragover', lane);
    drag('drop', lane);
    expect(picture()).toBe('gulp');
    expect(lane.querySelector('.board-card')).not.toBeNull();

    vi.advanceTimersByTime(4000);
    expect(lane.querySelector('.froggor')).toBeNull();
    expect(picture()).toBe('sleep');
    vi.useRealTimers();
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
      el.getAttribute('aria-label')
    );

    expect(tabs).toEqual([
      'Blocked, 0',
      'Ready, 1',
      'In progress, 0',
      'Closed, 0'
    ]);
  });

  test('goes to the column of the tab', async () => {
    const { mount } = await setup(async () => null);
    const tab = Array.from(
      /** @type {NodeListOf<HTMLElement>} */ (
        mount.querySelectorAll('.lane-tab')
      )
    ).find((el) => el.textContent?.includes('Progress'));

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
