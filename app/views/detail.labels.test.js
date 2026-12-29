import { describe, expect, test, vi } from 'vitest';
import { createDetailView } from './detail.js';

function mountDiv() {
  const div = document.createElement('div');
  document.body.appendChild(div);
  return div;
}

describe('detail view labels', () => {
  test('shows labels and allows add/remove', async () => {
    const mount = mountDiv();
    let current = {
      id: 'UI-5',
      title: 'With labels',
      status: 'open',
      priority: 2,
      labels: ['frontend']
    };
    const stores = {
      /** @param {string} id */
      snapshotFor(id) {
        return id === 'detail:UI-5' ? [current] : [];
      },
      subscribe() {
        return () => {};
      }
    };
    const sendFn = vi.fn(async (type, payload) => {
      if (type === 'label-add') {
        current = { ...current, labels: [...current.labels, payload.label] };
        return current;
      }
      if (type === 'label-remove') {
        current = {
          ...current,
          labels: current.labels.filter((l) => l !== payload.label)
        };
        return current;
      }
      return current;
    });

    const view = createDetailView(mount, sendFn, undefined, stores);
    await view.load('UI-5');

    // Initial chip present
    expect(mount.querySelectorAll('.labels .badge').length).toBe(1);

    const input = /** @type {HTMLInputElement} */ (
      mount.querySelector('.labels input')
    );
    input.value = 'backend';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.form?.requestSubmit();
    await vi.waitFor(() =>
      expect(mount.querySelectorAll('.labels .badge').length).toBe(2)
    );

    expect(sendFn).toHaveBeenCalledWith('label-add', {
      id: 'UI-5',
      label: 'backend'
    });

    // Remove the first label by clicking the × button
    const removeBtn = /** @type {HTMLButtonElement} */ (
      mount.querySelector('.labels .badge button')
    );
    removeBtn.click();
    await vi.waitFor(() =>
      expect(mount.querySelectorAll('.labels .badge').length).toBe(1)
    );
    expect(sendFn).toHaveBeenCalledWith('label-remove', {
      id: 'UI-5',
      label: 'frontend'
    });
  });
});
