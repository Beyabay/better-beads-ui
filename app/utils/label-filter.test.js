import { describe, expect, test } from 'vitest';
import { matchesLabel, normalizeLabelFilter } from './label-filter.js';

describe('utils/label-filter', () => {
  test('normalizes a non-string to any label', () => {
    const result = normalizeLabelFilter(['frontend']);

    expect(result).toBe('');
  });

  test('trims a persisted label', () => {
    const result = normalizeLabelFilter('  frontend ');

    expect(result).toBe('frontend');
  });

  test('passes every issue when the filter is empty', () => {
    const issue = { id: 'UI-1' };

    const result = matchesLabel(issue, '');

    expect(result).toBe(true);
  });

  test('passes an issue that has the label', () => {
    const issue = { id: 'UI-1', labels: ['backend', 'frontend'] };

    const result = matchesLabel(issue, 'frontend');

    expect(result).toBe(true);
  });

  test('rejects an issue without labels', () => {
    const issue = { id: 'UI-1' };

    const result = matchesLabel(issue, 'frontend');

    expect(result).toBe(false);
  });

  test('matches the whole label only', () => {
    const issue = { id: 'UI-1', labels: ['frontend-legacy'] };

    const result = matchesLabel(issue, 'frontend');

    expect(result).toBe(false);
  });
});
