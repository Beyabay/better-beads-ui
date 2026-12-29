import { describe, expect, test, vi } from 'vitest';
import { createDetailView } from './detail.js';

describe('views/detail empty acceptance criteria', () => {
  test('offers a button that starts them', async () => {
    document.body.innerHTML =
      '<section class="panel"><div id="mount"></div></section>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('mount'));

    /** @type {any} */
    const issue = {
      id: 'UI-200',
      title: 'Empty acceptance',
      acceptance: '',
      acceptance_criteria: '',
      status: 'open',
      priority: 2
    };

    const stores = {
      /** @param {string} id */
      snapshotFor(id) {
        return id === 'detail:UI-200' ? [issue] : [];
      },
      subscribe() {
        return () => {};
      }
    };
    const view = createDetailView(
      mount,
      async (type, payload) => {
        if (type === 'edit-text') {
          const f = /** @type {any} */ (payload).field;
          const v = /** @type {any} */ (payload).value;
          expect(f).toBe('acceptance');
          /** @type {any} */ (issue)[f] = v;
          return issue;
        }
        throw new Error('Unexpected: ' + type);
      },
      undefined,
      stores
    );

    await view.load('UI-200');

    // Heading should be omitted when empty
    expect(mount.querySelector('.acceptance .props-card__title')).toBeNull();

    const add_button = Array.from(mount.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Acceptance criteria'
    );
    add_button?.click();
    const ta = /** @type {HTMLTextAreaElement} */ (
      mount.querySelector('.acceptance textarea')
    );
    expect(ta).toBeTruthy();
    ta.value = 'Step 1';

    // Save via Cmd/Ctrl+Enter
    const key = new KeyboardEvent('keydown', { key: 'Enter', metaKey: true });
    ta.dispatchEvent(key);

    // Back to read mode, content rendered
    await vi.waitFor(() =>
      expect(mount.querySelector('.acceptance .md')?.textContent).toContain(
        'Step 1'
      )
    );
  });
});
