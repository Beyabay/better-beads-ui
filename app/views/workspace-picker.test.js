import { describe, expect, test, vi } from 'vitest';
import { createStore } from '../state.js';
import { createWorkspacePicker } from './workspace-picker.js';

const SHOP = { path: '/work/shop', database: '' };
const BLOG = { path: '/work/blog', database: '' };

/**
 * @param {(path: string) => Promise<void>} onChange
 * @param {any[]} [available]
 */
function setup(onChange, available = [SHOP, BLOG]) {
  document.body.innerHTML = '<div id="m"></div>';
  const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
  const store = createStore({ workspace: { current: SHOP, available } });
  createWorkspacePicker(mount, store, onChange);
  return { mount, store };
}

function select() {
  return /** @type {HTMLSelectElement} */ (document.querySelector('select'));
}

/**
 * @param {string} path
 */
function pick(path) {
  select().value = path;
  select().dispatchEvent(new Event('change'));
}

describe('views/workspace-picker', () => {
  test('is a plain name with one workspace', () => {
    const { mount } = setup(async () => {}, [SHOP]);

    expect(mount.textContent?.trim()).toBe('shop');
    expect(select()).toBeNull();
  });

  test('switches to the picked workspace, and waits for it', async () => {
    const onChange = vi.fn(async () => {});
    setup(onChange);

    pick(BLOG.path);

    expect(onChange).toHaveBeenCalledWith(BLOG.path);
    expect(select().disabled).toBe(true);
    await vi.waitFor(() => expect(select().disabled).toBe(false));
  });

  test('shows the workspace it is still on after a failed switch', async () => {
    setup(async () => {
      throw new Error('gone');
    });

    pick(BLOG.path);
    await vi.waitFor(() => expect(select().disabled).toBe(false));

    expect(select().value).toBe(SHOP.path);
  });
});
