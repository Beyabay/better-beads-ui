import { createServer } from 'node:http';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fetchListForSubscription } from './list-adapters.js';
import { attachWsServer, handleMessage } from './ws.js';

// Mock adapters BEFORE importing ws.js to ensure the mock is applied
vi.mock('./list-adapters.js', () => ({
  fetchListForSubscription: vi.fn(async () => {
    // Return a simple, deterministic list for any spec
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

beforeEach(startServer);

describe('ws list subscriptions', () => {
  test('refresh emits upsert/delete after subscribe', async () => {
    vi.useFakeTimers();
    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };

    // Initial subscribe
    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(
        JSON.stringify({
          id: 'sub-2',
          type: /** @type {any} */ ('subscribe-list'),
          payload: { id: 'c2', type: 'all-issues' }
        })
      )
    );

    // Clear initial snapshot
    sock.sent = [];

    // Change adapter to simulate one added, one updated, one removed
    const mock = /** @type {import('vitest').Mock} */ (
      fetchListForSubscription
    );
    mock.mockResolvedValueOnce({
      ok: true,
      items: [
        { id: 'A', updated_at: 2, closed_at: null }, // updated
        { id: 'C', updated_at: 1, closed_at: null } // added
      ]
    });

    // Trigger refresh
    reportChange();
    await vi.advanceTimersByTimeAsync(60);

    const events = sock.sent
      .map((m) => {
        try {
          return JSON.parse(m);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    const upserts = events.filter((e) => e && e.type === 'upsert');
    const deletes = events.filter((e) => e && e.type === 'delete');
    expect(upserts.length).toBeGreaterThan(0);
    expect(deletes.length).toBeGreaterThan(0);
    vi.useRealTimers();
  });
  test('subscribe-list attaches and publishes initial snapshot', async () => {
    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };

    const req = {
      id: 'sub-1',
      type: /** @type {any} */ ('subscribe-list'),
      payload: { id: 'c1', type: 'in-progress-issues' }
    };
    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(JSON.stringify(req))
    );

    // Expect an OK reply for subscribe-list
    const last = sock.sent[sock.sent.length - 1];
    const reply = JSON.parse(last);
    expect(reply && reply.ok).toBe(true);
    expect(reply && reply.type).toBe('subscribe-list');

    // Expect a snapshot event was sent containing issues
    const snapshot_envelope = sock.sent
      .map((m) => {
        try {
          return JSON.parse(m);
        } catch {
          return null;
        }
      })
      .find((o) => o && o.type === 'snapshot');
    expect(!!snapshot_envelope).toBe(true);
    expect(snapshot_envelope.payload && snapshot_envelope.payload.id).toBe(
      'c1'
    );
    expect(Array.isArray(snapshot_envelope.payload.issues)).toBe(true);
    expect(snapshot_envelope.payload.issues.length).toBeGreaterThan(0);
  });

  test('subscribe-list returns bd_error payload when adapter fails', async () => {
    const mock = /** @type {import('vitest').Mock} */ (
      fetchListForSubscription
    );
    mock.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'bd_error',
        message: 'bd failed: out of sync',
        details: { exit_code: 1 }
      }
    });

    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };

    const req = {
      id: 'sub-error',
      type: /** @type {any} */ ('subscribe-list'),
      payload: { id: 'c-err', type: 'all-issues' }
    };

    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(JSON.stringify(req))
    );

    const last = sock.sent[sock.sent.length - 1];
    const reply = JSON.parse(last);
    expect(reply && reply.ok).toBe(false);
    expect(reply && reply.error && reply.error.code).toBe('bd_error');
    expect(reply && reply.error && reply.error.message).toContain(
      'out of sync'
    );
    expect(reply && reply.error && reply.error.details.exit_code).toBe(1);
  });

  test('a list is not refreshed after unsubscribe-list', async () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const sock = /** @type {any} */ ({ send, readyState: 1, OPEN: 1 });
    /**
     * @param {string} type
     * @param {unknown} payload
     */
    const request = (type, payload) =>
      handleMessage(
        sock,
        Buffer.from(JSON.stringify({ id: type, type, payload }))
      );
    await request('subscribe-list', { id: 'c1', type: 'all-issues' });
    await request('unsubscribe-list', { id: 'c1' });
    const fetchList = vi.mocked(fetchListForSubscription);
    fetchList.mockClear();

    reportChange();
    await vi.advanceTimersByTimeAsync(60);
    vi.useRealTimers();

    expect(JSON.parse(send.mock.calls.at(-1)?.[0]).payload).toEqual({
      id: 'c1',
      unsubscribed: true
    });
    expect(fetchList).not.toHaveBeenCalled();
  });

  test('sends the error of bd to subscribers when a refresh fails', async () => {
    vi.useFakeTimers();
    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };
    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(
        JSON.stringify({
          id: 'sub',
          type: 'subscribe-list',
          payload: { id: 'mine', type: 'ready-issues' }
        })
      )
    );
    sock.sent = [];
    const error = { code: 'bd_error', message: 'Error: disk full' };
    /** @type {import('vitest').Mock} */ (
      fetchListForSubscription
    ).mockResolvedValueOnce({ ok: false, error });

    reportChange();
    await vi.advanceTimersByTimeAsync(50);
    vi.useRealTimers();

    expect(sock.sent.map((msg) => JSON.parse(msg))).toEqual([
      expect.objectContaining({
        type: 'list-error',
        payload: { id: 'mine', error }
      })
    ]);
  });

  test('closed-issues pre-filter applies before diff', async () => {
    const now = Date.now();
    // Configure adapter mock for this test case
    const mock = /** @type {import('vitest').Mock} */ (
      fetchListForSubscription
    );
    mock.mockResolvedValueOnce({
      ok: true,
      items: [
        { id: 'old', updated_at: now - 3000, closed_at: now - 2000 },
        { id: 'recent', updated_at: now - 100, closed_at: now - 100 },
        { id: 'open', updated_at: now - 50, closed_at: null }
      ]
    });

    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };

    const since = now - 1000;
    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(
        JSON.stringify({
          id: 'sub-closed',
          type: /** @type {any} */ ('subscribe-list'),
          payload: { id: 'c-closed', type: 'closed-issues', params: { since } }
        })
      )
    );

    const snapshot = sock.sent
      .map((msg) => JSON.parse(msg))
      .find((msg) => msg.type === 'snapshot');
    expect(
      snapshot.payload.issues.map((/** @type {any} */ issue) => issue.id)
    ).toEqual(['recent']);
  });

  test('subscribe-list accepts status-blocked-issues', async () => {
    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };

    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(
        JSON.stringify({
          id: 'sub-status-blocked',
          type: /** @type {any} */ ('subscribe-list'),
          payload: {
            id: 'tab:board:status-blocked',
            type: 'status-blocked-issues'
          }
        })
      )
    );

    const last = sock.sent[sock.sent.length - 1];
    const reply = JSON.parse(last);
    // Without the validator allowlist entry this is rejected as bad_request
    // and the Blocked lane silently stays empty.
    expect(reply && reply.error).toBeUndefined();
    expect(reply && reply.ok).toBe(true);

    const snapshot_envelope = sock.sent
      .map((m) => {
        try {
          return JSON.parse(m);
        } catch {
          return null;
        }
      })
      .find((o) => o && o.type === 'snapshot');
    expect(snapshot_envelope?.payload?.id).toBe('tab:board:status-blocked');
  });

  test('subscribe-list rejects unknown subscription type', async () => {
    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };

    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(
        JSON.stringify({
          id: 'bad-sub',
          type: /** @type {any} */ ('subscribe-list'),
          payload: { id: 'c-bad', type: 'not-supported' }
        })
      )
    );

    const last = sock.sent[sock.sent.length - 1];
    const reply = JSON.parse(last);
    expect(reply && reply.ok).toBe(false);
    expect(reply && reply.error && reply.error.code).toBe('bad_request');
  });

  test('subscribe-list accepts issue-detail with id and publishes snapshot', async () => {
    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };

    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(
        JSON.stringify({
          id: 'sub-detail-1',
          type: /** @type {any} */ ('subscribe-list'),
          payload: {
            id: 'detail:UI-1',
            type: 'issue-detail',
            params: { id: 'UI-1' }
          }
        })
      )
    );

    const last = sock.sent[sock.sent.length - 1];
    const reply = JSON.parse(last);
    expect(reply && reply.ok).toBe(true);
    expect(reply && reply.type).toBe('subscribe-list');

    const snapshot_envelope = sock.sent
      .map((m) => {
        try {
          return JSON.parse(m);
        } catch {
          return null;
        }
      })
      .find((o) => o && o.type === 'snapshot');
    expect(!!snapshot_envelope).toBe(true);
    expect(snapshot_envelope.payload && snapshot_envelope.payload.id).toBe(
      'detail:UI-1'
    );
    expect(Array.isArray(snapshot_envelope.payload.issues)).toBe(true);
  });

  test('subscribe-list issue-detail enforces id', async () => {
    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };

    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(
        JSON.stringify({
          id: 'bad-detail',
          type: /** @type {any} */ ('subscribe-list'),
          payload: { id: 'detail:UI-X', type: 'issue-detail' }
        })
      )
    );
    const last = sock.sent[sock.sent.length - 1];
    const reply = JSON.parse(last);
    expect(reply && reply.ok).toBe(false);
    expect(reply && reply.error && reply.error.code).toBe('bad_request');
  });

  test('subscribe-list closed-issues validates since param', async () => {
    const sock = {
      sent: /** @type {string[]} */ ([]),
      readyState: 1,
      OPEN: 1,
      /** @param {string} msg */
      send(msg) {
        this.sent.push(String(msg));
      }
    };

    await handleMessage(
      /** @type {any} */ (sock),
      Buffer.from(
        JSON.stringify({
          id: 'bad-since',
          type: /** @type {any} */ ('subscribe-list'),
          payload: {
            id: 'c-closed',
            type: 'closed-issues',
            params: { since: 'yesterday' }
          }
        })
      )
    );
    const last = sock.sent[sock.sent.length - 1];
    const reply = JSON.parse(last);
    expect(reply && reply.ok).toBe(false);
    expect(reply && reply.error && reply.error.code).toBe('bad_request');
  });
});
