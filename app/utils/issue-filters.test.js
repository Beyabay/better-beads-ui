import { describe, expect, test } from 'vitest';
import { UNASSIGNED, applyFilters } from './issue-filters.js';

const ISSUES = [
  { id: 'bd-1', title: 'Login epic', assignee: 'mia', labels: ['web'] },
  { id: 'bd-1.2', title: 'Login form', assignee: 'ben', labels: ['web'] },
  { id: 'bd-10', title: 'Export', assignee: ' ', labels: ['api'] },
  { id: 'bd-7', title: 'Reset password', parent: 'bd-1' }
];

/**
 * @param {Parameters<typeof applyFilters>[1]} filters
 * @param {Parameters<typeof applyFilters>[2]} [parentOf]
 */
function idsFor(filters, parentOf) {
  return applyFilters(ISSUES, filters, parentOf).map((it) => it.id);
}

describe('utils/issue-filters', () => {
  test('keeps everything without filters', () => {
    expect(idsFor({})).toEqual(['bd-1', 'bd-1.2', 'bd-10', 'bd-7']);
  });

  test.each([
    ['LOGIN', ['bd-1', 'bd-1.2']],
    ['login ben', ['bd-1.2']],
    ['form login', ['bd-1.2']],
    ['api', ['bd-10']],
    ['bd-7', ['bd-7']],
    ['  ', ['bd-1', 'bd-1.2', 'bd-10', 'bd-7']]
  ])('finds %j in ids, titles, labels and assignees', (search, ids) => {
    expect(idsFor({ search })).toEqual(ids);
  });

  test('narrows to a person, or to issues without one', () => {
    expect(idsFor({ assignee: 'mia' })).toEqual(['bd-1']);
    expect(idsFor({ assignee: UNASSIGNED })).toEqual(['bd-10', 'bd-7']);
  });

  test('keeps an epic with its children, and no epic with a similar id', () => {
    expect(idsFor({ epic: 'bd-1' })).toEqual(['bd-1', 'bd-1.2', 'bd-7']);
  });

  test('looks up a parent the list does not carry', () => {
    const parentOf = (/** @type {string} */ id) =>
      id === 'bd-10' ? 'bd-3' : undefined;

    expect(idsFor({ epic: 'bd-3' }, parentOf)).toEqual(['bd-10']);
  });

  test('applies all filters together', () => {
    expect(idsFor({ label: 'web', epic: 'bd-1', search: 'form' })).toEqual([
      'bd-1.2'
    ]);
  });
});
