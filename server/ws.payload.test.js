import { expect, test, vi } from 'vitest';
import { MESSAGE_TYPES } from '../app/protocol.js';
import { handleMessage } from './ws.js';

vi.mock('./bd.js', () => {
  const failed = async () => ({ code: 1, stdout: '', stderr: 'no database' });
  return {
    getBdCapabilities: async () => ({ message: 'no database' }),
    getGitUserName: async () => '',
    runBd: failed,
    runBdJson: failed
  };
});

test.each(
  MESSAGE_TYPES.flatMap((type) => [
    [type, 'no payload', undefined],
    [type, 'a null payload', null],
    [type, 'a text payload', 'text']
  ])
)('answers %s with %s', async (type, _name, payload) => {
  const ws = { send: vi.fn(), readyState: 1, OPEN: 1 };

  await handleMessage(
    /** @type {any} */ (ws),
    Buffer.from(JSON.stringify({ id: '1', type, payload }))
  );

  const replies = ws.send.mock.calls.map(([text]) => JSON.parse(text));
  expect(replies).toContainEqual(expect.objectContaining({ id: '1', type }));
});
