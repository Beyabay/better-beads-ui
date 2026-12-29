import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createDeleteDialog } from './delete-dialog.js';

function dialog() {
  return /** @type {HTMLDialogElement} */ (
    document.querySelector('[role="alertdialog"]')
  );
}

/**
 * @param {string} text
 */
function clickButton(text) {
  Array.from(dialog().querySelectorAll('button'))
    .find((b) => b.textContent?.trim() === text)
    ?.click();
}

describe('views/delete-dialog', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  test('names the issue, and starts on the button that keeps it', () => {
    createDeleteDialog(async () => {}).open('UI-1', '<b>Login</b>');

    expect(dialog().hasAttribute('open')).toBe(true);
    expect(dialog().textContent).toContain('UI-1');
    expect(dialog().textContent).toContain('<b>Login</b>');
    expect(document.activeElement?.textContent?.trim()).toBe('Keep it');
  });

  test('keeps the issue', () => {
    const onConfirm = vi.fn(async () => {});
    createDeleteDialog(onConfirm).open('UI-1', 'Login');

    clickButton('Keep it');

    expect(dialog().hasAttribute('open')).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test('deletes the issue it was opened for last', () => {
    const onConfirm = vi.fn(async () => {});
    const { open } = createDeleteDialog(onConfirm);
    open('UI-1', 'Login');
    clickButton('Keep it');
    open('UI-2', 'Export');

    clickButton('Delete');

    expect(onConfirm.mock.calls).toEqual([['UI-2']]);
    expect(dialog().hasAttribute('open')).toBe(false);
  });
});
