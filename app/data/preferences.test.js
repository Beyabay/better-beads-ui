import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createStore } from '../state.js';
import { setCustomStatuses } from '../utils/status.js';
import {
  loadPreferences,
  savePreferences,
  saveWorkspace,
  savedWorkspace
} from './preferences.js';

describe('data/preferences', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    setCustomStatuses([]);
  });

  test('starts with the defaults on the first visit', () => {
    const state = createStore(loadPreferences()).getState();

    expect(state).toEqual(createStore().getState());
  });

  test('brings every setting back on the next visit', () => {
    const store = createStore(loadPreferences());
    savePreferences(store);

    store.setState({
      view: 'board',
      filters: {
        status: ['open', 'blocked'],
        search: 'login',
        type: ['bug'],
        label: 'web',
        assignee: 'mia',
        epic: 'UI-1'
      },
      board: { closed_filter: '30' },
      display: { created: true, due: false }
    });

    expect(createStore(loadPreferences()).getState()).toEqual(store.getState());
  });

  test('keeps a filter on a custom status', () => {
    const store = createStore(loadPreferences());
    savePreferences(store);
    setCustomStatuses([{ name: 'paused', category: 'active' }]);
    store.setState({
      custom_statuses: [{ name: 'paused', category: 'active' }],
      filters: { status: ['paused'] }
    });
    setCustomStatuses([]);

    expect(loadPreferences().filters?.status).toEqual(['paused']);
  });

  test('reads the types an earlier version saved', () => {
    window.localStorage.setItem(
      'beads-ui.filters',
      JSON.stringify({ types: ['bug', 'nonsense'] })
    );

    expect(loadPreferences().filters?.type).toEqual(['bug']);
  });

  test('ignores values it cannot read', () => {
    window.localStorage.setItem('beads-ui.filters', '{broken');
    window.localStorage.setItem('beads-ui.view', 'calendar');
    window.localStorage.setItem('beads-ui.board', '{"closed_filter":"99"}');
    window.localStorage.setItem('beads-ui.display', '{"labels":"yes"}');

    const state = createStore(loadPreferences()).getState();

    expect(state).toEqual(createStore().getState());
  });

  test('writes only the setting that changed', () => {
    const store = createStore();
    savePreferences(store);
    const set_item = vi.spyOn(Storage.prototype, 'setItem');

    store.setState({ view: 'epics' });
    store.setState({ selected_id: 'UI-1' });

    expect(set_item.mock.calls).toEqual([['beads-ui.view', 'epics']]);
  });

  test('remembers the workspace', () => {
    expect(savedWorkspace()).toBeNull();

    saveWorkspace('/work/app');

    expect(savedWorkspace()).toBe('/work/app');
  });
});
