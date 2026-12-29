import { afterEach, describe, expect, test } from 'vitest';
import { setCustomStatuses } from '../utils/status.js';
import { issuesSpec, listsFor } from './view-lists.js';

afterEach(() => {
  setCustomStatuses([]);
});

describe('data/view-lists: issuesSpec', () => {
  test.each([
    [[], { type: 'all-issues' }],
    [['ready'], { type: 'ready-issues' }],
    [['all'], { type: 'all-issues', params: { closed: true } }],
    [['in_progress'], { type: 'in-progress-issues' }],
    [['closed'], { type: 'closed-issues' }],
    [['open', 'blocked'], { type: 'all-issues' }],
    [['open', 'closed'], { type: 'all-issues', params: { closed: true } }]
  ])('asks for the smallest list that holds %j', (status, spec) => {
    expect(issuesSpec({ status })).toEqual(spec);
  });

  test('counts a custom done status as closed', () => {
    setCustomStatuses([{ name: 'resolved', category: 'done' }]);

    expect(issuesSpec({ status: ['resolved', 'closed'] })).toEqual({
      type: 'closed-issues'
    });
  });
});

describe('data/view-lists: listsFor', () => {
  test.each(/** @type {const} */ (['issues', 'epics', 'board']))(
    'follows the catalog of open issues in the %s view',
    (view) => {
      const lists = listsFor({ view, filters: {} });

      expect(lists.catalog.spec).toEqual({ type: 'all-issues' });
    }
  );

  test('follows only the lists of the active view', () => {
    const issues = listsFor({ view: 'issues', filters: {} });
    const epics = listsFor({ view: 'epics', filters: {} });

    expect(Object.keys(issues)).toEqual(['tab:issues', 'catalog']);
    expect(Object.keys(epics)).toEqual(['tab:epics', 'catalog']);
  });

  test('adds the custom status list to the board only when there are open ones', () => {
    setCustomStatuses([{ name: 'resolved', category: 'done' }]);
    const without = listsFor({ view: 'board', filters: {} });
    setCustomStatuses([{ name: 'paused', category: 'active' }]);
    const with_custom = listsFor({ view: 'board', filters: {} });

    expect(without).not.toHaveProperty('tab:board:custom');
    expect(with_custom['tab:board:custom'].spec).toEqual({
      type: 'custom-status-issues'
    });
  });
});
