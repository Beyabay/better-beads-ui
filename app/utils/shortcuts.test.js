import { beforeEach, describe, expect, test, vi } from 'vitest';
import { listenForShortcuts } from './shortcuts.js';

const create = vi.fn();
const search = vi.fn();
listenForShortcuts({
  c: { run: create },
  k: { ctrl: true, everywhere: true, run: search }
});

/**
 * @param {string} selector
 * @param {KeyboardEventInit} init
 */
function press(selector, init) {
  const ev = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init
  });
  document.querySelector(selector)?.dispatchEvent(ev);
  return ev;
}

describe('utils/shortcuts', () => {
  beforeEach(() => {
    create.mockClear();
    search.mockClear();
    document.body.innerHTML = '<input /><select></select><p></p>';
  });

  test('runs the command of a key, and keeps the key from the page', () => {
    const ev = press('p', { key: 'c' });

    expect(create).toHaveBeenCalledTimes(1);
    expect(ev.defaultPrevented).toBe(true);
  });

  test.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }])(
    'leaves the key to the browser with %j',
    (modifier) => {
      const ev = press('p', { key: 'c', ...modifier });

      expect(create).not.toHaveBeenCalled();
      expect(ev.defaultPrevented).toBe(false);
    }
  );

  test.each(['input', 'select'])('stays quiet in a focused %s', (selector) => {
    press(selector, { key: 'c' });

    expect(create).not.toHaveBeenCalled();
  });

  test('stays quiet while a dialog is open', () => {
    document.body.insertAdjacentHTML('beforeend', '<dialog open></dialog>');

    press('p', { key: 'c' });

    expect(create).not.toHaveBeenCalled();
  });

  test('runs a command that works everywhere while typing in a dialog', () => {
    document.body.innerHTML = '<dialog open><input /></dialog>';

    press('input', { key: 'k', ctrlKey: true });
    press('input', { key: 'K', metaKey: true });

    expect(search).toHaveBeenCalledTimes(2);
  });

  test('needs Ctrl when the shortcut has it', () => {
    press('p', { key: 'k' });

    expect(search).not.toHaveBeenCalled();
  });
});
