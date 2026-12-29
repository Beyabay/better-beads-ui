import { afterEach, describe, expect, test, vi } from 'vitest';
import { createIssueDialog } from './issue-dialog.js';

/**
 * @param {Partial<Parameters<typeof createIssueDialog>[1]>} [options]
 */
function setup(options = {}) {
  document.body.innerHTML = '<button id="card"></button><div id="m"></div>';
  const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
  const onClose = vi.fn();
  const onStep = vi.fn();
  const dialog = createIssueDialog(mount, { onClose, onStep, ...options });
  document.getElementById('card')?.focus();
  dialog.open('UI-1');
  return { dialog, mount, onClose, onStep };
}

/**
 * @param {string} name
 */
function button(name) {
  return /** @type {HTMLButtonElement} */ (
    document.querySelector(`button[aria-label="${name}"]`)
  );
}

/**
 * @param {Element} target
 * @param {KeyboardEventInit} init
 */
function press(target, init) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, ...init })
  );
}

describe('views/issue-dialog', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  test('steps to the previous and the next issue', () => {
    const { onStep } = setup({ canStep: () => true });

    button('Previous issue').click();
    button('Next issue').click();

    expect(onStep.mock.calls).toEqual([[-1], [1]]);
  });

  test('offers no step past the end of the list', () => {
    const { dialog, onStep } = setup({ canStep: (step) => step === -1 });

    expect(button('Previous issue').disabled).toBe(false);
    expect(button('Next issue').disabled).toBe(true);
    press(dialog.getMount(), { key: 'j' });

    expect(onStep).not.toHaveBeenCalled();
  });

  test('steps with J and K, but not while typing', () => {
    const { dialog, onStep } = setup({ canStep: () => true });
    const body = dialog.getMount();
    body.innerHTML = '<textarea></textarea>';

    press(body, { key: 'j' });
    press(body, { key: 'k' });
    press(body, { key: 'k', ctrlKey: true });
    press(/** @type {Element} */ (body.querySelector('textarea')), {
      key: 'j'
    });

    expect(onStep.mock.calls).toEqual([[1], [-1]]);
  });

  test('follows the issue it shows', () => {
    const canStep = vi.fn(() => false);
    const { dialog, mount } = setup({ canStep });
    canStep.mockReturnValue(true);

    dialog.open('UI-2');

    expect(mount.querySelector('header')?.textContent).toContain('UI-2');
    expect(button('Next issue').disabled).toBe(false);
  });

  test('closes with the button, and gives the focus back', () => {
    const { mount, onClose } = setup();

    button('Close').click();

    expect(mount.querySelector('dialog')?.hasAttribute('open')).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement?.id).toBe('card');
  });

  test('copies the link of the issue', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });
    setup({ linkFor: (id) => `http://board/#/issues?issue=${id}` });

    button('Copy link').click();

    await vi.waitFor(() =>
      expect(document.querySelector('.toast')?.textContent).toBe('Link copied')
    );
    expect(writeText).toHaveBeenCalledWith('http://board/#/issues?issue=UI-1');
  });
});
