import { describe, expect, test, vi } from 'vitest';
import { createTestIssueStores } from '../test-stores.js';
import { createListView } from './list.js';

describe('views/list inline edits', () => {
  test('priority select dispatches update and refreshes row', async () => {
    document.body.innerHTML = '<aside id="mount" class="panel"></aside>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));

    const initial = [
      {
        id: 'UI-1',
        title: 'One',
        status: 'open',
        priority: 1,
        issue_type: 'task'
      },
      {
        id: 'UI-2',
        title: 'Two',
        status: 'open',
        priority: 2,
        issue_type: 'bug'
      }
    ];

    /** @type {{ calls: Array<{ type: string, payload: any }> }} */
    const spy = { calls: [] };
    let current = [...initial];

    /** @type {(type: string, payload?: any) => Promise<any>} */
    const send = vi.fn(async (type, payload) => {
      spy.calls.push({ type, payload });
      // no list-issues requests in push-only mode
      if (type === 'update-priority') {
        const id = payload.id;
        const idx = current.findIndex((x) => x.id === id);
        if (idx >= 0) {
          // simulate server-side update, then push an upsert to the store
          const updated = { ...current[idx], priority: 4 };
          current[idx] = updated;
          issueStores.storeOf('tab:issues').applyPush({
            type: 'upsert',
            id: 'tab:issues',
            revision: 2,
            issue: updated
          });
        }
        return {};
      }
      throw new Error('Unexpected');
    });
    const issueStores = createTestIssueStores();
    issueStores.storeOf('tab:issues').applyPush({
      type: 'snapshot',
      id: 'tab:issues',
      revision: 1,
      issues: current
    });

    const view = createListView(mount, send, undefined, undefined, issueStores);
    await view.load();

    const firstRow = /** @type {HTMLElement} */ (
      mount.querySelector('tr.issue-row[data-issue-id="UI-1"]')
    );
    expect(firstRow).toBeTruthy();
    const prio = /** @type {HTMLSelectElement} */ (
      firstRow.querySelector('select.badge--priority')
    );
    expect(prio.value).toBe('1');

    // Change to a different priority; handler should call update-priority.
    prio.value = '4';
    prio.dispatchEvent(new Event('change'));

    await Promise.resolve();

    const types = spy.calls.map((c) => c.type);
    expect(types).toContain('update-priority');

    const prio2 = /** @type {HTMLSelectElement} */ (
      mount.querySelector(
        'tr.issue-row[data-issue-id="UI-1"] select.badge--priority'
      )
    );
    expect(prio2.value).toBe('4');
  });

  test('type select dispatches update-type and offers decision option', async () => {
    document.body.innerHTML = '<aside id="mount" class="panel"></aside>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));

    const initial = [
      {
        id: 'UI-1',
        title: 'One',
        status: 'open',
        priority: 1,
        issue_type: 'task'
      }
    ];

    /** @type {{ calls: Array<{ type: string, payload: any }> }} */
    const spy = { calls: [] };
    let current = [...initial];

    /** @type {(type: string, payload?: any) => Promise<any>} */
    const send = vi.fn(async (type, payload) => {
      spy.calls.push({ type, payload });
      if (type === 'update-type') {
        const id = payload.id;
        const idx = current.findIndex((x) => x.id === id);
        if (idx >= 0) {
          const updated = { ...current[idx], issue_type: payload.type };
          current[idx] = updated;
          issueStores.storeOf('tab:issues').applyPush({
            type: 'upsert',
            id: 'tab:issues',
            revision: 2,
            issue: updated
          });
        }
        return {};
      }
      throw new Error('Unexpected');
    });
    const issueStores = createTestIssueStores();
    issueStores.storeOf('tab:issues').applyPush({
      type: 'snapshot',
      id: 'tab:issues',
      revision: 1,
      issues: current
    });

    const view = createListView(mount, send, undefined, undefined, issueStores);
    await view.load();

    const row = /** @type {HTMLElement} */ (
      mount.querySelector('tr.issue-row[data-issue-id="UI-1"]')
    );
    expect(row).toBeTruthy();
    const typeSel = /** @type {HTMLSelectElement} */ (
      row.querySelector('select.badge--type')
    );
    expect(typeSel).toBeTruthy();
    expect(typeSel.value).toBe('task');

    // 'decision' must be present as an option
    const optionValues = Array.from(typeSel.options).map((o) => o.value);
    expect(optionValues).toContain('decision');

    typeSel.value = 'feature';
    typeSel.dispatchEvent(new Event('change'));

    await Promise.resolve();

    const typeCall = spy.calls.find((c) => c.type === 'update-type');
    expect(typeCall).toBeTruthy();
    expect(typeCall && typeCall.payload).toEqual({
      id: 'UI-1',
      type: 'feature'
    });

    const typeSel2 = /** @type {HTMLSelectElement} */ (
      mount.querySelector(
        'tr.issue-row[data-issue-id="UI-1"] select.badge--type'
      )
    );
    expect(typeSel2.value).toBe('feature');
  });

  test('status select offers only the human-settable statuses', async () => {
    document.body.innerHTML = '<aside id="mount" class="panel"></aside>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
    const issueStores = createTestIssueStores();
    issueStores.storeOf('tab:issues').applyPush({
      type: 'snapshot',
      id: 'tab:issues',
      revision: 1,
      issues: [
        {
          id: 'UI-1',
          title: 'One',
          status: 'open',
          priority: 1,
          issue_type: 'task'
        }
      ]
    });
    const view = createListView(
      mount,
      async () => [],
      undefined,
      undefined,
      issueStores
    );
    await view.load();

    const select = /** @type {HTMLSelectElement} */ (
      mount.querySelector(
        'tr.issue-row[data-issue-id="UI-1"] select.badge--status'
      )
    );
    expect(Array.from(select.options).map((o) => o.value)).toEqual([
      'open',
      'in_progress',
      'blocked',
      'deferred',
      'closed'
    ]);
  });

  test('status select shows a machine-managed current status but disables it', async () => {
    document.body.innerHTML = '<aside id="mount" class="panel"></aside>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
    const issueStores = createTestIssueStores();
    issueStores.storeOf('tab:issues').applyPush({
      type: 'snapshot',
      id: 'tab:issues',
      revision: 1,
      issues: [
        {
          id: 'UI-9',
          title: 'Pinned one',
          status: 'pinned',
          priority: 1,
          issue_type: 'task'
        }
      ]
    });
    const view = createListView(
      mount,
      async () => [],
      undefined,
      undefined,
      issueStores
    );
    await view.load();

    const select = /** @type {HTMLSelectElement} */ (
      mount.querySelector(
        'tr.issue-row[data-issue-id="UI-9"] select.badge--status'
      )
    );
    expect(Array.from(select.options).map((o) => o.value)).toEqual([
      'open',
      'in_progress',
      'blocked',
      'deferred',
      'closed',
      'pinned'
    ]);
    expect(select.value).toBe('pinned');
    expect(select.classList.contains('is-pinned')).toBe(true);

    // The out-of-set option must display (so the select tells the truth) but
    // never be choosable: `update-status pinned` is rejected by the server.
    const disabled_by_value = Object.fromEntries(
      Array.from(select.options).map((o) => [o.value, o.disabled])
    );
    expect(disabled_by_value).toEqual({
      open: false,
      in_progress: false,
      blocked: false,
      deferred: false,
      closed: false,
      pinned: true
    });
  });

  test('shows the saved status again after a refused change', async () => {
    document.body.innerHTML = '<aside id="mount" class="panel"></aside>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
    const issue_stores = createTestIssueStores();
    issue_stores.storeOf('tab:issues').applyPush({
      type: 'snapshot',
      id: 'tab:issues',
      revision: 1,
      issues: [{ id: 'UI-1', title: 'One', status: 'open' }]
    });
    const send = vi.fn(async () => {
      throw new Error('refused');
    });
    createListView(mount, send, undefined, undefined, issue_stores);
    const select = /** @type {HTMLSelectElement} */ (
      mount.querySelector('select[aria-label="Status"]')
    );

    select.value = 'closed';
    select.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(select.value).toBe('open');
  });

  test('keeps a title that is being typed when its row moves', async () => {
    document.body.innerHTML = '<aside id="mount"></aside>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
    const issue_stores = createTestIssueStores();
    const issues = ['One', 'Two', 'Three'].map((title, i) => ({
      id: `UI-${i + 1}`,
      title,
      status: 'open',
      priority: i
    }));
    const store = issue_stores.storeOf('tab:issues');
    store.applyPush({
      type: 'snapshot',
      id: 'tab:issues',
      revision: 1,
      issues
    });
    const send = vi.fn(async () => null);
    createListView(mount, send, undefined, undefined, issue_stores);
    const input = () =>
      /** @type {HTMLInputElement} */ (mount.querySelector('.inline-edit'));
    /** @type {HTMLElement} */ (
      mount.querySelector('[aria-label="Rename UI-1"]')
    ).click();
    input().value = 'Half typ';

    store.applyPush({
      type: 'upsert',
      id: 'tab:issues',
      revision: 2,
      issue: { ...issues[0], title: 'Changed elsewhere', priority: 4 }
    });
    // A browser takes the focus away from an element that moves.
    const row = /** @type {HTMLElement} */ (input().closest('tr'));
    const insertBefore = Node.prototype.insertBefore;
    vi.spyOn(Node.prototype, 'insertBefore').mockImplementation(
      /** @this {Node} */ function (node, before) {
        if (node.contains(row) && document.activeElement === input()) {
          input().blur();
        }
        return insertBefore.call(this, node, before);
      }
    );
    await vi.waitFor(() =>
      expect(
        mount.querySelector('tbody tr')?.getAttribute('data-issue-id')
      ).toBe('UI-2')
    );
    await Promise.resolve();
    vi.restoreAllMocks();

    expect(send).not.toHaveBeenCalled();
    expect(input().value).toBe('Half typ');
    expect(document.activeElement).toBe(input());
  });
});
