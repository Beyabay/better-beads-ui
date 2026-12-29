import { describe, expect, test } from 'vitest';
import { keyOf } from './subscriptions.js';
import { validateSubscribeListPayload } from './validators.js';

/**
 * @param {unknown} [params]
 */
function validateAllIssues(params) {
  return validateSubscribeListPayload({ id: 'x', type: 'all-issues', params });
}

describe('all-issues params', () => {
  test('passes closed on to the subscription', () => {
    const result = validateAllIssues({ closed: true });

    expect(result).toEqual({
      ok: true,
      id: 'x',
      spec: { type: 'all-issues', params: { closed: true } }
    });
  });

  test('passes the parent on without the space around it', () => {
    const result = validateAllIssues({ closed: true, parent: ' UI-1 ' });

    expect(result).toMatchObject({
      ok: true,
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
      const result = validateAllIssues(params);
      return result.ok && keyOf(result.spec);
    });

    expect(new Set(keys).size).toBe(4);
  });

  test.each([undefined, {}, { closed: false }])(
    'shares the plain subscription for %o',
    (params) => {
      const result = validateAllIssues(params);

      expect(result).toEqual({
        ok: true,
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
    const result = validateAllIssues(params);

    expect(result).toMatchObject({ ok: false, code: 'bad_request' });
  });
});
