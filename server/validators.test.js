import { describe, expect, test } from 'vitest';
import { keyOf } from './subscriptions.js';
import { BadRequest, parseSubscribeList } from './validators.js';

/**
 * @param {Record<string, unknown>} [params]
 */
function parseAllIssues(params) {
  return parseSubscribeList({ id: 'x', type: 'all-issues', params });
}

describe('all-issues params', () => {
  test('passes closed on to the subscription', () => {
    const result = parseAllIssues({ closed: true });

    expect(result).toEqual({
      id: 'x',
      spec: { type: 'all-issues', params: { closed: true } }
    });
  });

  test('passes the parent on without the space around it', () => {
    const result = parseAllIssues({ closed: true, parent: ' UI-1 ' });

    expect(result).toMatchObject({
      spec: { params: { closed: true, parent: 'UI-1' } }
    });
  });

  test('gives every parent a list of its own', () => {
    const keys = [
      { parent: 'UI-1' },
      { parent: 'UI-2' },
      { closed: true, parent: 'UI-1' },
      { closed: true }
    ].map((params) => {
      const result = parseAllIssues(params);
      return keyOf(result.spec);
    });

    expect(new Set(keys).size).toBe(4);
  });

  test.each([undefined, {}, { closed: false }])(
    'shares the plain subscription for %o',
    (params) => {
      const result = parseAllIssues(params);

      expect(result).toEqual({
        id: 'x',
        spec: { type: 'all-issues', params: undefined }
      });
    }
  );

  test.each([
    { closed: 'yes' },
    { limit: 5 },
    { closed: true, limit: 5 },
    { parent: ' ' },
    { parent: 3 }
  ])('rejects %o', (params) => {
    expect(() => parseAllIssues(params)).toThrow(BadRequest);
  });
});

test.each(['2026-01-01', -1, 1e20])(
  'rejects closed-issues since %o',
  (since) => {
    const payload = { id: 'x', type: 'closed-issues', params: { since } };

    expect(() => parseSubscribeList(payload)).toThrow(BadRequest);
  }
);
