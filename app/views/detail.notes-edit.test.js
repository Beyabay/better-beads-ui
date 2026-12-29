import { describe, expect, test, vi } from 'vitest';
import { createDetailView } from './detail.js';

describe('views/detail notes edit', () => {
  test('enables editing, saves, and persists notes', async () => {
    document.body.innerHTML =
      '<section class="panel"><div id="mount"></div></section>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));

    /** @type {any} */
    const issue = {
      id: 'UI-117',
      title: 'Notes editable',
      description: '',
      notes: '',
      status: 'open',
      priority: 2
    };

    const stores = {
      /** @param {string} id */
      snapshotFor(id) {
        return id === 'detail:UI-117' ? [issue] : [];
      },
      subscribe() {
        return () => {};
      }
    };
    const view = createDetailView(
      mount,
      async (type, payload) => {
        if (type === 'edit-text') {
          // Expect notes field update
          const f = /** @type {any} */ (payload).field;
          const v = /** @type {any} */ (payload).value;
          expect(f).toBe('notes');
          /** @type {any} */ (issue)[f] = v;
          return issue;
        }
        throw new Error('Unexpected type: ' + type);
      },
      undefined,
      stores
    );

    await view.load('UI-117');

    const add_button = Array.from(mount.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Notes'
    );
    add_button?.click();

    const ta = /** @type {HTMLTextAreaElement} */ (
      mount.querySelector('.notes textarea')
    );
    expect(ta).toBeTruthy();
    ta.value = 'New notes text';

    // Save via Ctrl+Enter
    const key = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true });
    ta.dispatchEvent(key);

    // Back to read mode with markdown rendering
    await vi.waitFor(() =>
      expect(mount.querySelector('.notes .md')?.textContent).toContain(
        'New notes text'
      )
    );
  });
});
