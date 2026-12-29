import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { showToast } from './toast.js';

function toast() {
  return document.querySelector('.toast');
}

describe('utils/toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('shows a message and takes it away again', () => {
    showToast('Saved', 'success', 1000);
    expect(toast()?.textContent).toBe('Saved');
    expect(toast()?.getAttribute('role')).toBe('status');

    vi.advanceTimersByTime(1000);

    expect(toast()).toBeNull();
  });

  test('announces an error at once, and leaves time to read a long one', () => {
    showToast('x'.repeat(100), 'error', 1000);

    vi.advanceTimersByTime(5000);

    expect(toast()?.getAttribute('role')).toBe('alert');
    vi.advanceTimersByTime(1000);
    expect(toast()).toBeNull();
  });

  test('shows the message inside an open dialog, which covers the page', () => {
    document.body.innerHTML = '<dialog open></dialog>';

    showToast('Saved');

    expect(toast()?.parentElement?.tagName).toBe('DIALOG');
  });
});
