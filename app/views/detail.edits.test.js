import { describe, expect, test, vi } from 'vitest';
import { createTestIssueStores } from '../test-stores.js';
import { createDetailView } from './detail.js';

/** @type {(impl: (type: string, payload?: unknown) => Promise<any>) => (type: string, payload?: unknown) => Promise<any>} */
const mockSend = (impl) => vi.fn(impl);

const held_issue = { id: 'UI-9', title: 'T', status: 'open', priority: 2 };

/** Open an issue whose saves are answered by hand. */
async function openWithHeldReplies() {
  document.body.innerHTML = '<div id="mount"></div>';
  const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
  /** @type {{ type: string, resolve: (issue: unknown) => void, reject: (err: Error) => void }[]} */
  const replies = [];
  const send = mockSend((type) =>
    type === 'get-comments'
      ? Promise.resolve([])
      : new Promise((resolve, reject) => {
          replies.push({ type, resolve, reject });
        })
  );
  const view = createDetailView(mount, send, undefined, {
    snapshotFor: () => [held_issue],
    subscribe: () => () => {}
  });
  await view.load(held_issue.id);

  /** @param {string} label */
  const field = (label) =>
    /** @type {HTMLSelectElement} */ (
      mount.querySelector(`select[aria-label="${label}"]`)
    );
  /**
   * @param {string} label
   * @param {string} value
   */
  const change = (label, value) => {
    field(label).value = value;
    field(label).dispatchEvent(new Event('change'));
  };
  return { change, field, replies };
}

describe('views/detail edits', () => {
  test('updates status via dropdown', async () => {
    document.body.innerHTML =
      '<section class="panel"><div id="mount"></div></section>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));

    const initial = {
      id: 'UI-7',
      title: 'T',
      description: 'D',
      status: 'open',
      priority: 2
    };
    const updated = { ...initial, status: 'in_progress' };

    const stores1 = {
      /** @param {string} id */
      snapshotFor(id) {
        return id === 'detail:UI-7' ? [initial] : [];
      },
      subscribe() {
        return () => {};
      }
    };
    const send = mockSend(async (type, payload) => {
      if (type === 'update-status') {
        expect(payload).toEqual({ id: 'UI-7', status: 'in_progress' });
        // simulate server reconcile payload
        return updated;
      }
      throw new Error('Unexpected');
    });

    const view = createDetailView(mount, send, undefined, stores1);
    await view.load('UI-7');

    const select = /** @type {HTMLSelectElement} */ (
      mount.querySelector('select')
    );
    expect(select.value).toBe('open');

    // Trigger change
    select.value = 'in_progress';
    select.dispatchEvent(new Event('change'));

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const select2 = /** @type {HTMLSelectElement} */ (
      mount.querySelector('select')
    );
    expect(select2.value).toBe('in_progress');
  });

  test('sends quick changes one after the other and keeps them all', async () => {
    const { change, field, replies } = await openWithHeldReplies();

    change('Status', 'in_progress');
    change('Priority', '0');
    await vi.waitFor(() => expect(replies).toHaveLength(1));
    expect(replies[0].type).toBe('update-status');

    replies[0].resolve({ ...held_issue, status: 'in_progress' });
    await vi.waitFor(() => expect(replies).toHaveLength(2));
    expect(field('Priority').value).toBe('0');

    replies[1].resolve({ ...held_issue, status: 'in_progress', priority: 0 });
    await vi.waitFor(() => expect(field('Priority').value).toBe('0'));
    expect(field('Status').value).toBe('in_progress');
  });

  test('shows the saved status after two quick changes are both refused', async () => {
    const { change, field, replies } = await openWithHeldReplies();

    change('Status', 'in_progress');
    change('Status', 'closed');
    await vi.waitFor(() => expect(replies).toHaveLength(1));
    replies[0].reject(new Error('refused'));
    await vi.waitFor(() => expect(replies).toHaveLength(2));
    replies[1].reject(new Error('refused'));
    await vi.waitFor(() =>
      expect(document.querySelectorAll('.toast').length).toBeGreaterThan(0)
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(field('Status').value).toBe('open');
  });

  test('saves title and re-renders from reply', async () => {
    document.body.innerHTML =
      '<section class="panel"><div id="mount"></div></section>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
    const initial = {
      id: 'UI-8',
      title: 'Old',
      description: '',
      status: 'open',
      priority: 1
    };
    const stores2 = {
      /** @param {string} id */
      snapshotFor(id) {
        return id === 'detail:UI-8' ? [initial] : [];
      },
      subscribe() {
        return () => {};
      }
    };
    const send = mockSend(async (type, payload) => {
      if (type === 'edit-text') {
        const next = { ...initial, title: /** @type {any} */ (payload).value };
        return next;
      }
      throw new Error('Unexpected');
    });
    const view = createDetailView(mount, send, undefined, stores2);
    await view.load('UI-8');
    /** @type {HTMLButtonElement} */ (
      mount.querySelector('[aria-label="Edit title"]')
    ).click();
    const title_input = /** @type {HTMLTextAreaElement} */ (
      mount.querySelector('h2 textarea')
    );
    const save_button = /** @type {HTMLButtonElement} */ (
      mount.querySelector('.detail-title .btn.primary')
    );
    title_input.value = 'New Title';
    save_button.click();

    await vi.waitFor(() =>
      expect(mount.querySelector('h2')?.textContent?.trim()).toBe('New Title')
    );
  });

  test('shows why a description was not saved, and keeps the text', async () => {
    vi.useFakeTimers();
    document.body.innerHTML =
      '<section class="panel"><div id="mount"></div></section>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
    const initial = {
      id: 'UI-9',
      title: 'T',
      description: 'D',
      status: 'open',
      priority: 2
    };
    const stores3 = {
      /** @param {string} id */
      snapshotFor(id) {
        return id === 'detail:UI-9' ? [initial] : [];
      },
      subscribe() {
        return () => {};
      }
    };
    const send = mockSend(async (type) => {
      if (type === 'edit-text') {
        throw new Error('boom');
      }
      throw new Error('Unexpected');
    });
    const view = createDetailView(mount, send, undefined, stores3);
    await view.load('UI-9');
    // Enter edit mode
    const md = /** @type {HTMLDivElement} */ (mount.querySelector('.md'));
    md.click();
    const ta = /** @type {HTMLTextAreaElement} */ (
      mount.querySelector('textarea')
    );
    const btn = /** @type {HTMLButtonElement} */ (
      mount.querySelector('.editable-actions button')
    );
    ta.value = 'New D';
    btn.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector('.toast')?.textContent).toBe('boom');
    const area = /** @type {HTMLTextAreaElement} */ (
      mount.querySelector('.description textarea')
    );
    const save = /** @type {HTMLButtonElement} */ (
      mount.querySelector('.editable-actions button')
    );
    expect(area.value).toBe('New D');
    expect(save.disabled).toBe(false);
    // Auto-dismiss after a while
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();
  });

  test('status select offers only the human-settable statuses', async () => {
    document.body.innerHTML =
      '<section class="panel"><div id="mount"></div></section>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
    const issue = { id: 'UI-20', title: 'T', status: 'open', priority: 2 };
    const stores = {
      /** @param {string} id */
      snapshotFor(id) {
        return id === 'detail:UI-20' ? [issue] : [];
      },
      subscribe() {
        return () => {};
      }
    };
    const send = mockSend(async () => {
      throw new Error('Unexpected');
    });
    const view = createDetailView(mount, send, undefined, stores);
    await view.load('UI-20');

    const select = /** @type {HTMLSelectElement} */ (
      mount.querySelector('select.badge--status')
    );
    expect(Array.from(select.options).map((o) => o.value)).toEqual([
      'open',
      'in_progress',
      'blocked',
      'deferred',
      'closed'
    ]);
    expect(
      Array.from(select.options).map((o) => (o.textContent || '').trim())
    ).toEqual(['Open', 'In progress', 'Blocked', 'Deferred', 'Closed']);
  });

  test('status select shows a machine-managed current status but disables it', async () => {
    document.body.innerHTML =
      '<section class="panel"><div id="mount"></div></section>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
    const issue = { id: 'UI-21', title: 'T', status: 'hooked', priority: 2 };
    const stores = {
      /** @param {string} id */
      snapshotFor(id) {
        return id === 'detail:UI-21' ? [issue] : [];
      },
      subscribe() {
        return () => {};
      }
    };
    const send = mockSend(async () => {
      throw new Error('Unexpected');
    });
    const view = createDetailView(mount, send, undefined, stores);
    await view.load('UI-21');

    const select = /** @type {HTMLSelectElement} */ (
      mount.querySelector('select.badge--status')
    );
    expect(Array.from(select.options).map((o) => o.value)).toEqual([
      'open',
      'in_progress',
      'blocked',
      'deferred',
      'closed',
      'hooked'
    ]);
    expect(select.value).toBe('hooked');
    expect(select.classList.contains('is-hooked')).toBe(true);

    // The out-of-set option must display (so the select tells the truth) but
    // never be choosable: `update-status hooked` is rejected by the server.
    const disabled_by_value = Object.fromEntries(
      Array.from(select.options).map((o) => [o.value, o.disabled])
    );
    expect(disabled_by_value).toEqual({
      open: false,
      in_progress: false,
      blocked: false,
      deferred: false,
      closed: false,
      hooked: true
    });
  });

  test('says that the issue is gone when it was deleted during a save', async () => {
    document.body.innerHTML = '<div id="mount"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
    const issue_stores = createTestIssueStores();
    const id = 'detail:UI-9';
    const store = issue_stores.storeOf(id);
    store.applyPush({
      type: 'snapshot',
      id,
      revision: 1,
      issues: [held_issue]
    });
    /** @type {(err: Error) => void} */
    let refuse = () => {};
    const send = mockSend((type) =>
      type === 'get-comments'
        ? Promise.resolve([])
        : new Promise((_, reject) => {
            refuse = reject;
          })
    );
    const view = createDetailView(mount, send, undefined, issue_stores);
    await view.load('UI-9');
    const status = /** @type {HTMLSelectElement} */ (
      mount.querySelector('select[aria-label="Status"]')
    );
    status.value = 'in_progress';
    status.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(send).toHaveBeenCalled());

    store.applyPush({ type: 'delete', id, revision: 2, issue_id: 'UI-9' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    refuse(new Error('no issue found'));

    await vi.waitFor(() =>
      expect(mount.textContent).toContain('This issue does not exist')
    );
  });
});
