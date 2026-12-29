import { describe, expect, test, vi } from 'vitest';
import {
  createHashRouter,
  parseHash,
  parseView,
  parseWorkspace
} from './router.js';
import { createStore } from './state.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('router', () => {
  test('parseHash extracts id', () => {
    expect(parseHash('#/issues?issue=UI-5')).toBe('UI-5');
    expect(parseHash('#/issue/UI-5')).toBe('UI-5');
    expect(parseHash('#/anything')).toBeNull();
    expect(parseHash('#/issues?issue=%25')).toBe('%');
    expect(parseHash('#/issue/%')).toBe('%');
  });

  test('router updates store and gotoIssue updates hash', () => {
    document.body.innerHTML = '<div></div>';
    const store = createStore();
    const router = createHashRouter(store);
    router.start();

    window.location.hash = '#/issue/UI-10';
    // Trigger handler synchronously
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(store.getState().selected_id).toBe('UI-10');

    router.gotoIssue('UI-11');
    expect(window.location.hash).toBe('#/issues?issue=UI-11');
    router.stop();
  });

  test('parseWorkspace extracts workspace path', () => {
    expect(parseWorkspace('#/board?workspace=/a/b&issue=UI-5')).toBe('/a/b');
    expect(parseWorkspace('#/issues?issue=UI-5&workspace=/a/b')).toBe('/a/b');
    expect(parseWorkspace('#/epics?workspace=/a%20b')).toBe('/a b');
    expect(parseWorkspace('#/board?issue=UI-5')).toBeNull();
    expect(parseWorkspace('#/issue/UI-5')).toBeNull();
    expect(parseWorkspace('#/board?workspace=')).toBeNull();
    expect(parseWorkspace('')).toBeNull();
  });

  test('legacy rewrite keeps the workspace', () => {
    document.body.innerHTML = '<div></div>';
    const store = createStore();
    const router = createHashRouter(store);
    window.location.hash = '#/issue/UI-12?workspace=/a b';

    router.start();

    expect(window.location.hash).toBe(
      '#/issues?issue=UI-12&workspace=%2Fa%20b'
    );
    expect(parseWorkspace(window.location.hash)).toBe('/a b');
    router.stop();
  });

  test('parseView resolves from hash and defaults to issues', () => {
    expect(parseView('#/issues')).toBe('issues');
    expect(parseView('#/epics')).toBe('epics');
    expect(parseView('#/board')).toBe('board');
    expect(parseView('')).toBe('issues');
    expect(parseView('#/unknown')).toBe('issues');
  });

  test('goes back past the issues it opened when the panel closes', async () => {
    window.history.pushState(null, '', '#/epics');
    window.history.pushState(null, '', '#/board');
    const store = createStore();
    const router = createHashRouter(store);
    router.start();
    const entries = window.history.length;

    router.gotoIssue('UI-1');
    await settle();
    router.gotoIssue('UI-2');
    await settle();
    router.gotoIssue('UI-3', { is_step: true });
    await settle();
    expect(window.history.length).toBe(entries + 2);
    router.closeIssue('board');

    await vi.waitFor(() => expect(window.location.hash).toBe('#/board'));
    expect(store.getState().selected_id).toBeNull();
    window.history.back();
    await vi.waitFor(() => expect(window.location.hash).toBe('#/epics'));
    router.stop();
  });

  test('stays on the page when the panel of a link closes', async () => {
    window.history.replaceState(null, '', '#/board?issue=UI-1');
    const entries = window.history.length;
    const store = createStore();
    const router = createHashRouter(store);
    router.start();

    router.closeIssue('board');

    expect(window.location.hash).toBe('#/board');
    expect(window.history.length).toBe(entries);
    expect(store.getState()).toMatchObject({
      selected_id: null,
      view: 'board'
    });
    router.stop();
  });
});
