import { expect, test } from 'vitest';
import { isRequest, makeError, makeOk, makeRequest } from './protocol.js';

const payload = { id: 'UI-1', field: 'title', value: 'X' };

test('a request is recognised after its way over the wire', () => {
  const req = makeRequest('edit-text', payload, 'r-1');

  const received = JSON.parse(JSON.stringify(req));

  expect(isRequest(received)).toBe(true);
  expect(received).toEqual({ id: 'r-1', type: 'edit-text', payload });
});

test.each([[null], [[]], [{}], [{ id: 'r-1' }], [{ id: 1, type: 'ping' }]])(
  '%j is no request',
  (value) => {
    expect(isRequest(value)).toBe(false);
  }
);

test('a reply carries the id and the type of its request', () => {
  const req = makeRequest('edit-text', payload, 'r-2');

  expect(makeOk(req, { id: 'UI-1' })).toEqual({
    id: 'r-2',
    ok: true,
    type: 'edit-text',
    payload: { id: 'UI-1' }
  });
  expect(makeError(req, 'not_found', 'Issue not found')).toMatchObject({
    id: 'r-2',
    ok: false,
    type: 'edit-text',
    error: { code: 'not_found', message: 'Issue not found' }
  });
});
