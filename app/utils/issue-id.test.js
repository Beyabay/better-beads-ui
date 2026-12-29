import { render } from 'lit-html';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { issueId } from './issue-id.js';

/**
 * @param {unknown} clipboard
 */
function stubClipboard(clipboard) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: clipboard
  });
}

function renderButton() {
  document.body.innerHTML = '<dialog open><div id="m"></div></dialog>';
  const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
  render(issueId('UI-12'), mount);
  return /** @type {HTMLButtonElement} */ (mount.querySelector('button'));
}

describe('utils/issue-id', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    stubClipboard(undefined);
    Reflect.deleteProperty(document, 'execCommand');
  });

  test('copies the id, says so, and goes back', async () => {
    const writeText = vi.fn(async () => {});
    stubClipboard({ writeText });
    const button = renderButton();

    button.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(writeText).toHaveBeenCalledWith('UI-12');
    expect(button.getAttribute('aria-label')).toBe('Copied UI-12');
    await vi.advanceTimersByTimeAsync(1200);
    expect(button.getAttribute('aria-label')).toBe('Copy issue ID UI-12');
  });

  test('does not open the issue around it', () => {
    stubClipboard({ writeText: async () => {} });
    const button = renderButton();
    const open = vi.fn();
    button.closest('dialog')?.addEventListener('click', open);
    button.closest('dialog')?.addEventListener('keydown', open);

    button.click();
    button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    );

    expect(open).not.toHaveBeenCalled();
  });

  test('copies without the Clipboard API, inside the open dialog', async () => {
    stubClipboard(undefined);
    let copied = '';
    document.execCommand = () => {
      const field = document.querySelector('dialog textarea');
      copied = /** @type {HTMLTextAreaElement} */ (field).value;
      return true;
    };
    const button = renderButton();

    button.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(copied).toBe('UI-12');
    expect(button.getAttribute('aria-label')).toBe('Copied UI-12');
    expect(document.querySelector('textarea')).toBeNull();
  });

  test('does not claim a copy the browser refused', async () => {
    stubClipboard({
      writeText: async () => {
        throw new Error('denied');
      }
    });
    const button = renderButton();

    button.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(button.getAttribute('aria-label')).toBe('Copy issue ID UI-12');
  });
});
