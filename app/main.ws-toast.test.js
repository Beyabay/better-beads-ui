import { describe, expect, test, vi } from 'vitest';
import { bootstrap } from './main.js';

// Mock ws client factory to inject a controllable client
/** @type {any} */
let CLIENT = null;
vi.mock('./ws.js', () => ({
  createWsClient: () => CLIENT
}));

describe('main websocket toast notifications', () => {
  test('says so while there is no connection, and when it is back', async () => {
    vi.useFakeTimers();
    CLIENT = {
      // Minimal send used during bootstrap (push-only tests avoid read RPCs)
      send: vi.fn(async () => []),
      /**
       * @param {string} type
       * @param {(p:any)=>void} handler
       */
      on(type, handler) {
        this._handler = handler;
        void type;
        return () => {};
      },
      /**
       * @param {(s: 'connecting'|'open'|'closed'|'reconnecting')=>void} handler
       */
      onConnection(handler) {
        this._conn = handler;
        return () => {};
      },
      /**
       * @param {'connecting'|'open'|'closed'|'reconnecting'} state
       */
      triggerConn(state) {
        if (this._conn) {
          this._conn(state);
        }
      },
      close() {},
      getState() {
        return 'open';
      }
    };

    document.body.innerHTML = '<main id="app"></main>';
    const root = /** @type {HTMLElement} */ (document.getElementById('app'));

    bootstrap(root);
    await Promise.resolve();

    CLIENT.triggerConn('reconnecting');
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(
      document.querySelector('.offline-sign:not([hidden])')?.textContent
    ).toContain('Not connected');

    CLIENT.triggerConn('open');
    await Promise.resolve();
    const toasts = Array.from(document.querySelectorAll('.toast'));
    expect(
      toasts.some((t) =>
        (t.textContent || '').toLowerCase().includes('reconnected')
      )
    ).toBe(true);

    // Let timers flush auto-dismiss to avoid leaking DOM between tests
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
  });
});
