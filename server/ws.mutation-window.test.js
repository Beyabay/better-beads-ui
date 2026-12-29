import { createServer } from 'node:http';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { runBdJson } from './bd.js';
import { fetchListForSubscription } from './list-adapters.js';
import { attachWsServer, handleMessage } from './ws.js';

vi.mock('./bd.js', () => ({ runBdJson: vi.fn(), runBd: vi.fn() }));
vi.mock('./list-adapters.js', () => ({
  fetchListForSubscription: vi.fn(async () => {
    return {
      ok: true,
      items: [
        { id: 'A', updated_at: 1, closed_at: null },
        { id: 'B', updated_at: 1, closed_at: null }
      ]
    };
  })
}));

/** Reports a change of the database to the server. */
let reportChange = () => {};

/** Start the server with a watcher that the test triggers by hand. */
function startServer() {
  attachWsServer(createServer(), {
    refresh_debounce_ms: 50,
    watchDb: (_root_dir, onChange) => {
      reportChange = onChange;
      return { close() {} };
    }
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

function makeSocket() {
  return {
    sent: /** @type {string[]} */ ([]),
    readyState: 1,
    OPEN: 1,
    /** @param {string} msg */
    send(msg) {
      this.sent.push(String(msg));
    }
  };
}

async function subscribeTwoLists() {
  const a = makeSocket();
  const b = makeSocket();
  await handleMessage(
    /** @type {any} */ (a),
    Buffer.from(
      JSON.stringify({
        id: 'l1',
        type: /** @type {any} */ ('subscribe-list'),
        payload: { id: 'c1', type: 'all-issues' }
      })
    )
  );
  await handleMessage(
    /** @type {any} */ (b),
    Buffer.from(
      JSON.stringify({
        id: 'l2',
        type: /** @type {any} */ ('subscribe-list'),
        payload: { id: 'c2', type: 'in-progress-issues' }
      })
    )
  );
}

describe('mutation window gating', () => {
  test('watcher-first resolves gate and refreshes once', async () => {
    startServer();

    await subscribeTwoLists();

    // Clear any refresh calls from initial subscriptions
    const mFetch = /** @type {import('vitest').Mock} */ (
      fetchListForSubscription
    );
    mFetch.mockClear();

    // Prepare mutation stubs
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mJson.mockResolvedValueOnce({ code: 0, stdoutJson: { id: 'UI-99' } });

    // Fire a mutation
    const ws = makeSocket();
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(
        JSON.stringify({
          id: 'create1',
          type: /** @type {any} */ ('create-issue'),
          payload: { title: 'X' }
        })
      )
    );

    // Simulate watcher event arriving before timeout
    reportChange();

    // Allow pending promises and microtasks to flush
    await vi.advanceTimersByTimeAsync(0);
    await Promise.resolve();

    // Exactly one refresh pass over active specs
    expect(mFetch.mock.calls.length).toBe(2);
  });

  test('timeout-first triggers refresh after 500ms', async () => {
    startServer();

    await subscribeTwoLists();

    const mFetch = /** @type {import('vitest').Mock} */ (
      fetchListForSubscription
    );
    mFetch.mockClear();

    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mJson.mockResolvedValueOnce({ code: 0, stdoutJson: { id: 'UI-100' } });

    const ws = makeSocket();
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(
        JSON.stringify({
          id: 'create2',
          type: /** @type {any} */ ('create-issue'),
          payload: { title: 'Y' }
        })
      )
    );

    // Before timeout, no refreshes triggered
    await vi.advanceTimersByTimeAsync(499);
    expect(mFetch.mock.calls.length).toBe(0);

    // After timeout, one refresh per active spec
    await vi.advanceTimersByTimeAsync(1);
    expect(mFetch.mock.calls.length).toBe(2);
  });
});
