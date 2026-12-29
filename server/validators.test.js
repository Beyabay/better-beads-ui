import { describe, expect, test } from 'vitest';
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

  test.each([{ closed: 'yes' }, { limit: 5 }, { closed: true, limit: 5 }])(
    'rejects %o',
    (params) => {
      const result = validateAllIssues(params);

      expect(result).toMatchObject({ ok: false, code: 'bad_request' });
    }
  );
});
