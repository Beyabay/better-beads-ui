import { expect, test, vi } from 'vitest';
import { getBdCapabilities } from './bd.js';
import { handleMessage } from './ws.js';

vi.mock('./bd.js', () => ({ getBdCapabilities: vi.fn() }));

/** @returns {Promise<any>} The reply. */
async function requestCapabilities() {
  const send = vi.fn();
  await handleMessage(
    /** @type {any} */ ({ send }),
    Buffer.from(JSON.stringify({ id: '1', type: 'get-capabilities' }))
  );
  return JSON.parse(send.mock.calls[0][0]);
}

test('replies with the version of bd', async () => {
  const versions = {
    bd_version: '0.47.0',
    bd_minimum: '1.0.0',
    bd_supported: false
  };
  /** @type {import('vitest').Mock} */ (getBdCapabilities).mockResolvedValue(
    versions
  );

  const reply = await requestCapabilities();

  expect(reply).toMatchObject({ ok: true, payload: versions });
});

test('replies with an error when bd is missing', async () => {
  /** @type {import('vitest').Mock} */ (getBdCapabilities).mockResolvedValue({
    message: 'bd was not found.'
  });

  const reply = await requestCapabilities();

  expect(reply).toMatchObject({
    ok: false,
    error: { code: 'bd_error', message: 'bd was not found.' }
  });
});
