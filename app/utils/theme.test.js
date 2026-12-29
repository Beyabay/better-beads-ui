import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { initTheme, toggleTheme } from './theme.js';

const system = Object.assign(new EventTarget(), { matches: false });

/**
 * @param {boolean} is_dark
 */
function setSystemTheme(is_dark) {
  system.matches = is_dark;
  system.dispatchEvent(new Event('change'));
}

function shownTheme() {
  return document.documentElement.getAttribute('data-theme');
}

describe('utils/theme', () => {
  beforeEach(() => {
    window.localStorage.clear();
    system.matches = false;
    vi.stubGlobal('matchMedia', () => system);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('follows the system until a theme is picked', () => {
    initTheme();
    expect(shownTheme()).toBe('light');

    setSystemTheme(true);

    expect(shownTheme()).toBe('dark');
  });

  test('keeps a picked theme when the system changes', () => {
    initTheme();
    toggleTheme();
    expect(shownTheme()).toBe('dark');

    setSystemTheme(true);
    setSystemTheme(false);

    expect(shownTheme()).toBe('dark');
  });

  test('remembers the picked theme', () => {
    initTheme();

    toggleTheme();
    expect(shownTheme()).toBe('dark');
    document.documentElement.removeAttribute('data-theme');
    initTheme();

    expect(shownTheme()).toBe('dark');
  });

  test('goes back to the first theme', () => {
    initTheme();

    toggleTheme();
    expect(shownTheme()).toBe('dark');
    toggleTheme();

    expect(shownTheme()).toBe('light');
  });
});
