import { describe, expect, test } from 'vitest';
import { CATALOG_ID, readCatalog } from './catalog.js';

/**
 * @param {any[]} issues
 */
function storesWith(issues) {
  return {
    /** @param {string} id */
    getStore: (id) => (id === CATALOG_ID ? { snapshot: () => issues } : null)
  };
}

describe('data/catalog', () => {
  test('is empty until the list is there', () => {
    const catalog = readCatalog({ getStore: () => null });

    expect(catalog.issues).toEqual([]);
    expect(catalog.get('UI-1')).toBeUndefined();
    expect(catalog.childrenOf('UI-1')).toEqual([]);
  });

  test('names every label and person once, in order', () => {
    const catalog = readCatalog(
      storesWith([
        { id: '1', assignee: 'mia ', labels: ['web', 'api'] },
        { id: '2', assignee: 'ben', labels: ['web'] },
        { id: '3', assignee: 'mia' },
        { id: '4', assignee: '' }
      ])
    );

    expect(catalog.assignees).toEqual(['ben', 'mia']);
    expect(catalog.labels).toEqual(['api', 'web']);
  });

  test('knows the epics and their children', () => {
    const catalog = readCatalog(
      storesWith([
        { id: 'E', issue_type: 'epic' },
        { id: 'A', issue_type: 'task', parent: 'E' },
        { id: 'B', issue_type: 'task', parent: 'E' },
        { id: 'C', issue_type: 'task' }
      ])
    );

    expect(catalog.epics.map((it) => it.id)).toEqual(['E']);
    expect(catalog.childrenOf('E').map((it) => it.id)).toEqual(['A', 'B']);
    expect(catalog.get('A')?.parent).toBe('E');
  });
});
