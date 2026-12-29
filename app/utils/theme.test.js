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

function themeSwitch() {
  return /** @type {HTMLInputElement} */ (
    document.getElementById('theme-switch')
  );
}

describe('utils/theme', () => {
  beforeEach(() => {
    window.localStorage.clear();
    system.matches = false;
    vi.stubGlobal('matchMedia', () => system);
    document.body.innerHTML = '<input id="theme-switch" type="checkbox" />';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('follows the system until a theme is picked', () => {
    initTheme();
    expect(shownTheme()).toBe('light');

    setSystemTheme(true);

    expect(shownTheme()).toBe('dark');
    expect(themeSwitch().checked).toBe(true);
  });

  test('keeps a picked theme when the system changes', () => {
    initTheme();
    toggleTheme();
    expect(shownTheme()).toBe('dark');

    setSystemTheme(true);
    setSystemTheme(false);

    expect(shownTheme()).toBe('dark');
  });

  test('picks the theme with the switch, and remembers it', () => {
    initTheme();

    themeSwitch().click();
    expect(shownTheme()).toBe('dark');
    document.documentElement.removeAttribute('data-theme');
    initTheme();

    expect(shownTheme()).toBe('dark');
  });

  test('moves the switch along when the theme is toggled elsewhere', () => {
    initTheme();

    toggleTheme();
    expect(themeSwitch().checked).toBe(true);
    toggleTheme();

    expect(themeSwitch().checked).toBe(false);
    expect(shownTheme()).toBe('light');
  });
});
