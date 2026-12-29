import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createLiveLists } from '../data/live-lists.js';
import { createSubscriptionIssueStores } from '../data/subscription-issue-stores.js';
import { createStore } from '../state.js';
import { createEpicsView } from './epics.js';

/** Let the coalesced store notifications arrive. */
async function settle() {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
  }
}

/**
 * Mount the Epics view over a list of epics.
 *
 * @param {any[]} epics
 * @param {Parameters<typeof createStore>[0]} [state]
 */
async function setup(epics, state = {}) {
  document.body.innerHTML = '<div id="m"></div>';
  const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
  const issue_stores = createSubscriptionIssueStores();
  /** @type {Map<string, number>} */
  const revisions = new Map();
  /**
   * @param {string} id
   * @param {any[]} issues
   */
  const push = async (id, issues) => {
    const revision = (revisions.get(id) || 0) + 1;
    revisions.set(id, revision);
    issue_stores
      .getStore(id)
      ?.applyPush({ type: 'snapshot', id, revision, issues });
    await settle();
  };
  issue_stores.register('tab:epics', { type: 'epics' });
  issue_stores.register('catalog', { type: 'all-issues' });
  await push('tab:epics', epics);

  const send = vi.fn(async () => null);
  const lists = createLiveLists({ send, stores: issue_stores });
  const goto_issue = vi.fn();
  const store = createStore({ view: 'epics', ...state });
  const view = createEpicsView(
    mount,
    send,
    goto_issue,
    lists,
    issue_stores,
    store
  );
  await view.load();
  return { mount, push, send, goto_issue, issue_stores, store, view };
}

/**
 * The lists named in the messages of one type.
 *
 * @param {{ mock: { calls: any[][] } }} send
 * @param {string} type
 */
function sentOf(send, type) {
  return send.mock.calls
    .filter(([sent_type]) => sent_type === type)
    .map(([, payload]) => payload.id);
}

/**
 * @param {HTMLElement} mount
 * @param {string} epic_id
 */
function toggleOf(mount, epic_id) {
  return /** @type {HTMLButtonElement} */ (
    mount.querySelector(`[data-epic-id="${epic_id}"] [aria-expanded]`)
  );
}

/**
 * @param {HTMLElement} mount
 */
function epicIds(mount) {
  return Array.from(mount.querySelectorAll('[data-epic-id]')).map((el) =>
    el.getAttribute('data-epic-id')
  );
}

/**
 * @param {HTMLElement} mount
 */
function childIds(mount) {
  return Array.from(mount.querySelectorAll('tr[data-issue-id]')).map((el) =>
    el.getAttribute('data-issue-id')
  );
}

const EPIC = { id: 'UI-1', title: 'Epic One', issue_type: 'epic' };

const CHILD = {
  id: 'UI-2',
  title: 'Alpha',
  status: 'open',
  priority: 1,
  issue_type: 'task'
};

/**
 * Mount one epic, expanded, with one child.
 */
async function setupExpanded() {
  const context = await setup([EPIC]);
  toggleOf(context.mount, 'UI-1').click();
  await context.push('epic:UI-1', [CHILD]);
  return context;
}

describe('views/epics', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test('expands an epic to all its children and opens the one clicked', async () => {
    const { mount, push, send, goto_issue } = await setup([EPIC]);

    toggleOf(mount, 'UI-1').click();
    await push('epic:UI-1', [
      CHILD,
      { ...CHILD, id: 'UI-3', status: 'closed', priority: 2 }
    ]);

    expect(send).toHaveBeenCalledWith('subscribe-list', {
      id: 'epic:UI-1',
      type: 'all-issues',
      params: { closed: true, parent: 'UI-1' }
    });
    expect(childIds(mount)).toEqual(['UI-2', 'UI-3']);
    /** @type {HTMLElement} */ (
      mount.querySelector('tr[data-issue-id="UI-2"]')
    ).click();
    expect(goto_issue).toHaveBeenCalledWith('UI-2');
  });

  test('sorts children by priority then created_at asc', async () => {
    const { mount, push } = await setup([EPIC]);
    toggleOf(mount, 'UI-1').click();

    await push('epic:UI-1', [
      { ...CHILD, id: 'UI-11', priority: 1, created_at: 200 },
      { ...CHILD, id: 'UI-12', priority: 1, created_at: 100 },
      { ...CHILD, id: 'UI-13', priority: 2, created_at: 50 }
    ]);

    expect(childIds(mount)).toEqual(['UI-12', 'UI-11', 'UI-13']);
  });

  test('counts the epics only once they have arrived', async () => {
    const { mount, push, issue_stores, view } = await setup([EPIC]);
    const title = () =>
      mount.querySelector('h2')?.textContent?.replace(/\s+/g, ' ').trim();
    expect(title()).toBe('Epics 1');

    issue_stores.unregister('tab:epics');
    issue_stores.register('tab:epics', { type: 'epics' });
    await view.load();
    expect(title()).toBe('Epics');

    await push('tab:epics', []);
    expect(title()).toBe('Epics 0');
  });

  test('says the children are loading until they arrive', async () => {
    const { mount, push } = await setup([EPIC]);

    toggleOf(mount, 'UI-1').click();

    expect(mount.querySelector('[role="status"].skeleton')).not.toBeNull();
    await push('epic:UI-1', []);
    expect(mount.querySelector('.skeleton')).toBeNull();
    expect(mount.textContent).toContain('No issues found');
  });

  test('clicking a select inside a row does not navigate', async () => {
    const { mount, goto_issue } = await setupExpanded();

    /** @type {HTMLSelectElement} */ (
      mount.querySelector('tr[data-issue-id] select')
    ).click();

    expect(goto_issue).not.toHaveBeenCalled();
  });

  test('the pencil edits the title and does not navigate', async () => {
    const { mount, goto_issue } = await setupExpanded();

    /** @type {HTMLButtonElement} */ (
      mount.querySelector('[aria-label="Rename UI-2"]')
    ).click();

    const input = /** @type {HTMLInputElement} */ (
      mount.querySelector('[aria-label="Edit title"]')
    );
    expect(input.value).toBe('Alpha');
    expect(goto_issue).not.toHaveBeenCalled();
  });

  test('stops following the children of an epic that is closed again', async () => {
    const { mount, send } = await setupExpanded();

    toggleOf(mount, 'UI-1').click();
    await settle();

    expect(childIds(mount)).toEqual([]);
    expect(sentOf(send, 'unsubscribe-list')).toEqual(['epic:UI-1']);
  });

  test('stops following children when the view is left, and follows them again', async () => {
    const { mount, push, view, send } = await setupExpanded();

    view.leave();
    await settle();
    expect(sentOf(send, 'unsubscribe-list')).toEqual(['epic:UI-1']);

    await view.load();
    await push('epic:UI-1', [CHILD]);
    expect(sentOf(send, 'subscribe-list')).toEqual(['epic:UI-1', 'epic:UI-1']);
    expect(toggleOf(mount, 'UI-1').getAttribute('aria-expanded')).toBe('true');
  });

  test('keeps an epic open on the next visit', async () => {
    await setupExpanded();

    const { mount, send } = await setup([EPIC]);

    expect(toggleOf(mount, 'UI-1').getAttribute('aria-expanded')).toBe('true');
    expect(sentOf(send, 'subscribe-list')).toEqual(['epic:UI-1']);
  });

  test('puts started epics first and finished ones last', async () => {
    const { mount } = await setup([
      { ...EPIC, id: 'DONE', status: 'closed', priority: 0 },
      { ...EPIC, id: 'NEW', status: 'open', priority: 0 },
      {
        ...EPIC,
        id: 'STARTED',
        status: 'open',
        total_children: 3,
        closed_children: 1
      },
      { ...EPIC, id: 'ACTIVE', status: 'in_progress', priority: 4 }
    ]);

    expect(epicIds(mount)).toEqual(['ACTIVE', 'STARTED', 'NEW', 'DONE']);
  });

  test.each([
    [5, 2],
    [183, 43]
  ])('counts %i issues by their status', async (total, closed) => {
    const { mount, push } = await setup([
      { ...EPIC, total_children: total, closed_children: closed }
    ]);
    await push('catalog', [
      EPIC,
      { ...CHILD, id: 'UI-1.1', parent: 'UI-1' },
      { ...CHILD, id: 'UI-1.2', parent: 'UI-1', status: 'in_progress' }
    ]);

    expect(
      Array.from(mount.querySelectorAll('.epic-count'), (it) =>
        it.getAttribute('title')
      )
    ).toEqual([
      `${closed} Closed`,
      '1 In progress',
      `${total - closed - 1} Open`
    ]);
  });

  test('finds an epic by the issues in it, and shows only those', async () => {
    const mias = { ...CHILD, assignee: 'mia', parent: 'UI-1' };
    const { mount, push, store } = await setup([EPIC, { ...EPIC, id: 'UI-9' }]);
    await push('catalog', [EPIC, mias]);
    toggleOf(mount, 'UI-1').click();
    await push('epic:UI-1', [mias, { ...CHILD, id: 'UI-3' }]);

    store.setState({ filters: { assignee: 'mia' } });

    expect(epicIds(mount)).toEqual(['UI-1']);
    expect(childIds(mount)).toEqual(['UI-2']);
  });

  test('shows the labels of an epic and of its issues', async () => {
    const labels = ['web', 'api'];
    const { mount, push } = await setup([{ ...EPIC, labels }], {
      display: { labels: true }
    });
    toggleOf(mount, 'UI-1').click();
    await push('epic:UI-1', [{ ...CHILD, labels }]);

    const chips = Array.from(mount.querySelectorAll('.chip--label'), (it) =>
      it.textContent?.trim()
    );

    expect(chips).toEqual(['web', 'api', 'web', 'api']);
  });

  test('shows only epics with the label, and follows the label filter', async () => {
    const { mount, store } = await setup(
      [
        { ...EPIC, id: 'UI-1', labels: ['frontend'] },
        { ...EPIC, id: 'UI-2', labels: ['backend'] }
      ],
      { filters: { label: 'frontend' } }
    );
    expect(epicIds(mount)).toEqual(['UI-1']);

    store.setState({ filters: { label: 'backend' } });

    expect(epicIds(mount)).toEqual(['UI-2']);
  });

  test('keeps the epics when an epic is picked as a filter in another view', async () => {
    const { mount } = await setup([EPIC, { ...EPIC, id: 'UI-9' }], {
      filters: { epic: 'UI-9' }
    });

    expect(epicIds(mount)).toEqual(['UI-1', 'UI-9']);
  });

  test('says there are no epics, whatever is filtered in the Issues view', async () => {
    const { mount } = await setup([], {
      filters: { status: ['open'], type: ['bug'] }
    });

    expect(mount.textContent).toContain('No epics yet');
  });

  test('J and K go through the epics and their issues, as they are shown', async () => {
    const { mount, push, goto_issue } = await setup([
      EPIC,
      { ...EPIC, id: 'UI-5', title: 'Epic Five' }
    ]);
    toggleOf(mount, 'UI-1').click();
    await push('epic:UI-1', [CHILD, { ...CHILD, id: 'UI-3', priority: 2 }]);
    /**
     * @param {string} key
     */
    const press = (key) => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      );
      return document.activeElement?.getAttribute('data-issue-id');
    };
    /** @type {HTMLElement} */ (
      mount.querySelector('a[data-issue-id="UI-1"]')
    ).focus();

    expect(['j', 'j', 'j', 'j'].map(press)).toEqual([
      'UI-2',
      'UI-3',
      'UI-5',
      'UI-5'
    ]);
    expect(press('k')).toBe('UI-3');

    press('Enter');

    expect(goto_issue).toHaveBeenCalledWith('UI-3');

    toggleOf(mount, 'UI-1').focus();

    expect(press('ArrowDown')).toBe('UI-2');
    expect(press('ArrowUp')).toBe('UI-1');
  });
});
