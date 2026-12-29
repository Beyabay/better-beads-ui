import { afterEach, describe, expect, test, vi } from 'vitest';
import { stayAboveKeyboard } from './dialog.js';

/**
 * An open dialog on a screen of 800 px.
 *
 * @param {{ height: number, scale: number, offsetTop: number }} visible - What
 * the keyboard and the zoom leave to see.
 */
function resizeTo(visible) {
  const view = Object.assign(new EventTarget(), visible);
  vi.stubGlobal('visualViewport', view);
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(
    800
  );
  const dialog = document.createElement('dialog');
  dialog.setAttribute('open', '');
  stayAboveKeyboard(dialog);
  view.dispatchEvent(new Event('resize'));
  return dialog.style;
}

describe('utils/dialog stayAboveKeyboard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('tells how much of the screen the keyboard covers', () => {
    const style = resizeTo({ height: 500, scale: 1, offsetTop: 20 });

    expect(style.getPropertyValue('--keyboard')).toBe('300px');
    expect(style.getPropertyValue('--view-top')).toBe('20px');
  });

  test('does not take zooming in for a keyboard', () => {
    const style = resizeTo({ height: 400, scale: 2, offsetTop: 20 });

    expect(style.getPropertyValue('--keyboard')).toBe('0px');
    expect(style.getPropertyValue('--view-top')).toBe('0px');
  });
});
