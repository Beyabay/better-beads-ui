import { describe, expect, test, vi } from 'vitest';
import { createTestIssueStores } from '../test-stores.js';
import { createDetailView } from './detail.js';

const LIST_ID = 'detail:UI-1';
const GONE = 'This issue does not exist';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Open UI-1, before the server sent it.
 *
 * @param {(type: string) => Promise<unknown>} [reply]
 */
function openIssue(reply = async () => null) {
  document.body.innerHTML = '<div id="mount"></div>';
  const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));
  const issue_stores = createTestIssueStores();
  const navigate = vi.fn();
  const view = createDetailView(mount, reply, navigate, issue_stores);
  void view.load('UI-1');
  const store = issue_stores.storeOf(LIST_ID);
  let revision = 0;
  /**
   * @param {string} type
   * @param {object} change
   */
  const push = async (type, change) => {
    store.applyPush({ type, id: LIST_ID, revision: ++revision, ...change });
    await settle();
  };
  return {
    mount,
    navigate,
    pushIssue: () =>
      push('snapshot', { issues: [{ id: 'UI-1', title: 'One' }] }),
    pushDelete: () => push('delete', { issue_id: 'UI-1' })
  };
}

describe('views/detail of an issue that is deleted', () => {
  test('says so when it was deleted somewhere else', async () => {
    const { mount, pushIssue, pushDelete } = openIssue();
    expect(mount.textContent).not.toContain(GONE);
    await pushIssue();
    expect(mount.textContent).toContain('One');

    await pushDelete();

    expect(mount.textContent).toContain(GONE);
    expect(mount.querySelector('input, textarea, select')).toBeNull();
  });

  test('shows the issue when it comes back', async () => {
    const { mount, pushIssue, pushDelete } = openIssue();
    await pushIssue();
    await pushDelete();

    await pushIssue();

    expect(mount.textContent).not.toContain(GONE);
    expect(mount.textContent).toContain('One');
  });

  test('closes without that message when it is deleted here', async () => {
    /** @type {(reply: unknown) => void} */
    let answer = () => {};
    const { mount, navigate, pushIssue, pushDelete } = openIssue((type) =>
      type === 'delete-issue'
        ? new Promise((resolve) => (answer = resolve))
        : Promise.resolve([])
    );
    await pushIssue();
    /** @type {HTMLButtonElement} */ (
      mount.querySelector('.delete-issue-btn')
    ).click();
    /** @type {HTMLButtonElement} */ (
      document.querySelector('#delete-confirm-btn')
    ).click();

    await pushDelete();

    expect(mount.textContent).not.toContain(GONE);
    expect(navigate).not.toHaveBeenCalled();

    answer({ deleted: true });
    await settle();

    expect(mount.textContent).not.toContain(GONE);
    expect(navigate).toHaveBeenCalledWith('#/issues');
  });
});
