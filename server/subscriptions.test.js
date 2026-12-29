import { describe, expect, test } from 'vitest';
import { computeDelta, keyOf, toItemsMap } from './subscriptions.js';

describe('subscriptions', () => {
  test('keyOf sorts params for stable keys', () => {
    const a = keyOf({ type: 'list', params: { status: 'open', limit: 50 } });
    const b = keyOf({ type: 'list', params: { limit: 50, status: 'open' } });
    expect(a).toBe('list?limit=50&status=open');
    expect(b).toBe('list?limit=50&status=open');
  });

  test('computeDelta returns added/updated/removed', () => {
    const prev = toItemsMap([
      { id: 'UI-1', updated_at: 1 },
      { id: 'UI-2', updated_at: 2 }
    ]);
    const next = toItemsMap([
      { id: 'UI-2', updated_at: 3 },
      { id: 'UI-3', updated_at: 1 }
    ]);
    const d = computeDelta(prev, next);
    expect(d.added).toEqual(['UI-3']);
    expect(d.updated).toEqual(['UI-2']);
    expect(d.removed).toEqual(['UI-1']);
  });

  test('computeDelta returns no changes for unchanged maps', () => {
    const prev = toItemsMap([
      { id: 'A', updated_at: 10, closed_at: null },
      { id: 'B', updated_at: 20, closed_at: null }
    ]);
    const next = toItemsMap([
      { id: 'A', updated_at: 10, closed_at: null },
      { id: 'B', updated_at: 20, closed_at: null }
    ]);
    const d = computeDelta(prev, next);
    expect(d.added).toEqual([]);
    expect(d.updated).toEqual([]);
    expect(d.removed).toEqual([]);
  });

  test('computeDelta handles empty sets', () => {
    const empty = toItemsMap([]);
    const some = toItemsMap([
      { id: 'X', updated_at: 1, closed_at: null },
      { id: 'Y', updated_at: 2, closed_at: null }
    ]);

    const d1 = computeDelta(empty, some);
    expect(d1.added.sort()).toEqual(['X', 'Y']);
    expect(d1.updated).toEqual([]);
    expect(d1.removed).toEqual([]);

    const d2 = computeDelta(some, empty);
    expect(d2.added).toEqual([]);
    expect(d2.updated).toEqual([]);
    expect(d2.removed.sort()).toEqual(['X', 'Y']);
  });

  test('computeDelta returns only updates when ids unchanged', () => {
    const prev = toItemsMap([
      { id: 'A', updated_at: 1, closed_at: null },
      { id: 'B', updated_at: 2, closed_at: null }
    ]);
    const next = toItemsMap([
      { id: 'A', updated_at: 3, closed_at: null },
      { id: 'B', updated_at: 5, closed_at: null }
    ]);
    const d = computeDelta(prev, next);
    expect(d.added).toEqual([]);
    expect(d.removed).toEqual([]);
    expect(d.updated.sort()).toEqual(['A', 'B']);
  });

  test.each([
    ['a dependency', { dependency_count: 0 }, { dependency_count: 1 }],
    ['a comment', { comment_count: 1 }, { comment_count: 2 }],
    ['a label', { labels: ['a'] }, { labels: ['a', 'b'] }],
    ['a first label', {}, { labels: ['a'] }],
    ['a parent', { parent: 'E-1' }, {}],
    [
      'the status of a dependency',
      { dependencies: [{ id: 'B', status: 'open' }] },
      { dependencies: [{ id: 'B', status: 'closed' }] }
    ]
  ])('computeDelta notices %s at the same updated_at', (_name, was, is) => {
    const prev = toItemsMap([
      { id: 'A', updated_at: 1, ...was },
      { id: 'B', updated_at: 1 }
    ]);
    const next = toItemsMap([
      { id: 'A', updated_at: 1, ...is },
      { id: 'B', updated_at: 1 }
    ]);

    const d = computeDelta(prev, next);

    expect(d).toEqual({ added: [], updated: ['A'], removed: [] });
  });
});
