import { createServer } from 'node:http';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fetchListForSubscription } from './list-adapters.js';
import { attachWsServer, handleMessage } from './ws.js';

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

describe('ws list refresh coalescing', () => {
  test('schedules one refresh per burst for active specs', async () => {
    startServer();

    // Two connected clients
    const a = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };
    const b = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };

    // Subscribe to two different lists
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

    // Clear initial refresh calls from subscribe-list
    const mock = /** @type {import('vitest').Mock} */ (
      fetchListForSubscription
    );
    mock.mockClear();

    // Simulate a burst of DB change events
    reportChange();
    reportChange();
    reportChange();

    // Before debounce, nothing ran
    expect(mock.mock.calls.length).toBe(0);
    await vi.advanceTimersByTimeAsync(49);
    expect(mock.mock.calls.length).toBe(0);

    // After debounce window, one refresh per active spec
    await vi.advanceTimersByTimeAsync(1);
    expect(mock.mock.calls.length).toBe(2);
    expect(
      mock.mock.calls.every((call) => call[1]?.priority === 'background')
    ).toBe(true);
  });

  test('keeps visible detail refreshes interactive', async () => {
    startServer();
    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} message */
      send(message) {
        this.sent.push(String(message));
      }
    };
    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(
        JSON.stringify({
          id: 'detail-sub',
          type: /** @type {any} */ ('subscribe-list'),
          payload: {
            id: 'detail:UI-1',
            type: 'issue-detail',
            params: { id: 'UI-1' }
          }
        })
      )
    );
    const mock = /** @type {import('vitest').Mock} */ (
      fetchListForSubscription
    );
    mock.mockClear();

    reportChange();
    await vi.advanceTimersByTimeAsync(50);

    expect(mock).toHaveBeenCalledWith(
      { type: 'issue-detail', params: { id: 'UI-1' } },
      expect.objectContaining({ priority: 'interactive' })
    );
  });
});
