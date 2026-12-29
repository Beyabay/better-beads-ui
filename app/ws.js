/**
 * @import { MessageType } from './protocol.js'
 */
/**
 * Persistent WebSocket client with reconnect, request/response correlation,
 * and simple event dispatching.
 *
 * Usage:
 *   const ws = createWsClient();
 *   const issue = await ws.send('update-status', { id: 'UI-1', status: 'open' });
 *   const off = ws.on('snapshot', (payload) => { <push event> });
 */
import { MESSAGE_TYPES, makeRequest, nextId } from './protocol.js';
import { debug } from './utils/logging.js';

/**
 * @typedef {'connecting'|'open'|'closed'|'reconnecting'} ConnectionState
 */

/**
 * @typedef {{ initialMs?: number, maxMs?: number, factor?: number, jitterRatio?: number }} BackoffOptions
 */

/**
 * @typedef {{ url?: string, backoff?: BackoffOptions }} ClientOptions
 */

/** How long a sleeping connection gets to answer, before it counts as lost. */
const WAKE_TIMEOUT_MS = 4000;

/**
 * Whether a request failed because the connection went away. Nobody knows then
 * whether the server got it.
 *
 * @param {any} err
 */
export function isDisconnected(err) {
  return err?.code === 'disconnected';
}

/**
 * Create a WebSocket client with auto-reconnect and message correlation.
 *
 * @param {ClientOptions} [options]
 */
export function createWsClient(options = {}) {
  const log = debug('ws');

  /** @type {BackoffOptions} */
  const backoff = {
    initialMs: options.backoff?.initialMs ?? 1000,
    maxMs: options.backoff?.maxMs ?? 30000,
    factor: options.backoff?.factor ?? 2,
    jitterRatio: options.backoff?.jitterRatio ?? 0.2
  };

  /** @type {() => string} */
  const resolveUrl = () => {
    if (options.url && options.url.length > 0) {
      return options.url;
    }
    if (typeof location !== 'undefined') {
      // Derive the WS path from the current document's directory so the
      // client works whether mounted at `/` or behind a reverse-proxy
      // subpath like `/backlog/`. `pathname` will be `/` or `/subpath/`
      // (the server always serves the SPA shell at a directory URL), so
      // stripping the trailing filename (if any) yields the mount dir.
      const base_path = location.pathname.replace(/\/[^/]*$/, '');
      return (
        (location.protocol === 'https:' ? 'wss://' : 'ws://') +
        location.host +
        base_path +
        '/ws'
      );
    }
    return 'ws://localhost/ws';
  };

  /** @type {WebSocket | null} */
  let ws = null;
  /** @type {ConnectionState} */
  let state = 'closed';
  /** @type {number} */
  let attempts = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let reconnect_timer = null;
  /** @type {boolean} */
  let should_reconnect = true;
  let heard_at = 0;

  /** @type {Map<string, { resolve: (v: any) => void, reject: (e: any) => void, type: string }>} */
  const pending = new Map();
  /** @type {Array<ReturnType<typeof makeRequest>>} */
  const queue = [];
  /** @type {Map<string, Set<(payload: any) => void>>} */
  const handlers = new Map();
  /** @type {Set<(s: ConnectionState) => void>} */
  const connection_handlers = new Set();

  /**
   * @param {ConnectionState} s
   */
  function notifyConnection(s) {
    for (const fn of Array.from(connection_handlers)) {
      try {
        fn(s);
      } catch {
        // ignore listener errors
      }
    }
  }

  function scheduleReconnect() {
    if (!should_reconnect || reconnect_timer) {
      return;
    }
    state = 'reconnecting';
    log('ws reconnecting…');
    notifyConnection(state);
    const base = Math.min(
      backoff.maxMs || 0,
      (backoff.initialMs || 0) * Math.pow(backoff.factor || 1, attempts)
    );
    const jitter = (backoff.jitterRatio || 0) * base;
    const delay = Math.max(
      0,
      Math.round(base + (Math.random() * 2 - 1) * jitter)
    );
    log('ws retry in %d ms (attempt %d)', delay, attempts + 1);
    reconnect_timer = setTimeout(() => {
      reconnect_timer = null;
      connect();
    }, delay);
  }

  /** @param {ReturnType<typeof makeRequest>} req */
  function sendRaw(req) {
    try {
      ws?.send(JSON.stringify(req));
    } catch (err) {
      log('ws send failed', err);
    }
  }

  function onOpen() {
    state = 'open';
    log('ws open');
    notifyConnection(state);
    attempts = 0;
    // flush queue
    while (queue.length) {
      const req = queue.shift();
      if (req) {
        sendRaw(req);
      }
    }
  }

  /** @param {MessageEvent} ev */
  function onMessage(ev) {
    heard_at = Date.now();
    /** @type {any} */
    let msg;
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      log('ws received non-JSON message');
      return;
    }
    if (!msg || typeof msg.id !== 'string' || typeof msg.type !== 'string') {
      log('ws received invalid envelope');
      return;
    }

    if (pending.has(msg.id)) {
      const entry = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.ok) {
        entry?.resolve(msg.payload);
      } else {
        entry?.reject(msg.error || new Error('ws error'));
      }
      return;
    }

    // Treat as server-initiated event
    const set = handlers.get(msg.type);
    if (set && set.size > 0) {
      for (const fn of Array.from(set)) {
        try {
          fn(msg.payload);
        } catch (err) {
          log('ws event handler error', err);
        }
      }
    } else {
      log('ws received unhandled message type: %s', msg.type);
    }
  }

  function onClose() {
    state = 'closed';
    log('ws closed');
    notifyConnection(state);
    // A request that waited fails too. It must not be sent later, after the
    // page said that it failed.
    queue.length = 0;
    for (const { reject } of pending.values()) {
      reject({ code: 'disconnected', message: 'The connection was lost' });
    }
    pending.clear();
    attempts += 1;
    scheduleReconnect();
  }

  function connect() {
    if (!should_reconnect) {
      return;
    }
    const url = resolveUrl();
    try {
      const socket = new WebSocket(url);
      ws = socket;
      log('ws connecting %s', url);
      state = 'connecting';
      notifyConnection(state);
      socket.addEventListener('open', onOpen);
      socket.addEventListener('message', onMessage);
      socket.addEventListener('close', () => {
        if (ws === socket) {
          ws = null;
          onClose();
        }
      });
    } catch (err) {
      log('ws connect failed %o', err);
      scheduleReconnect();
    }
  }

  /**
   * A phone that slept can hold a connection that is long gone, without a close
   * event. Ask the server, and connect again when it stays silent.
   */
  function onWake() {
    if (document.visibilityState === 'hidden') {
      return;
    }
    if (reconnect_timer) {
      clearTimeout(reconnect_timer);
      reconnect_timer = null;
      connect();
      return;
    }
    const socket = ws;
    if (!socket || socket.readyState !== socket.OPEN) {
      return;
    }
    const asked_at = Date.now();
    send('ping').catch(() => {});
    setTimeout(() => {
      if (ws === socket && heard_at < asked_at) {
        ws = null;
        socket.close();
        onClose();
      }
    }, WAKE_TIMEOUT_MS);
  }

  /**
   * Send a request and await its correlated reply payload.
   *
   * @param {MessageType} type
   * @param {unknown} [payload]
   * @returns {Promise<any>}
   */
  function send(type, payload) {
    if (!MESSAGE_TYPES.includes(type)) {
      return Promise.reject(new Error(`unknown message type: ${type}`));
    }
    const id = nextId();
    const req = makeRequest(type, payload, id);
    log('send %s id=%s', type, id);
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, type });
      if (ws && ws.readyState === ws.OPEN) {
        sendRaw(req);
      } else {
        log('queue %s id=%s (state=%s)', type, id, state);
        queue.push(req);
      }
    });
  }

  connect();
  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('online', onWake);

  return {
    send,
    /**
     * Register a handler for a server-initiated event type.
     * Returns an unsubscribe function.
     *
     * @param {MessageType} type
     * @param {(payload: any) => void} handler
     * @returns {() => void}
     */
    on(type, handler) {
      if (!handlers.has(type)) {
        handlers.set(type, new Set());
      }
      const set = handlers.get(type);
      set?.add(handler);
      return () => {
        set?.delete(handler);
      };
    },
    /**
     * Subscribe to connection state changes.
     *
     * @param {(state: ConnectionState) => void} handler
     * @returns {() => void}
     */
    onConnection(handler) {
      connection_handlers.add(handler);
      return () => {
        connection_handlers.delete(handler);
      };
    },
    /** Close and stop reconnecting. */
    close() {
      should_reconnect = false;
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('online', onWake);
      if (reconnect_timer) {
        clearTimeout(reconnect_timer);
        reconnect_timer = null;
      }
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    },
    /** For diagnostics in tests or UI. */
    getState() {
      return state;
    }
  };
}
