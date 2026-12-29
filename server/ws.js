/**
 * @import { Server } from 'node:http'
 * @import { RawData, WebSocket } from 'ws'
 * @import { RequestEnvelope } from '../app/protocol.js'
 * @import { HandlerResult } from './results.js'
 * @import { Subscription } from './subscriptions.js'
 * @import { WatchDatabase, Workspace } from './workspaces.js'
 */
import { WebSocketServer } from 'ws';
import { isRequest, makeError, makeOk } from '../app/protocol.js';
import { refuseHost, refuseOrigin } from './access.js';
import { getBdCapabilities, runBdJson } from './bd.js';
import { readGitBranch } from './git-branch.js';
import { jiraStatus } from './jira.js';
import { debug } from './logging.js';
import { getAvailableWorkspaces } from './registry-watcher.js';
import { bdFailure } from './results.js';
import { getCustomStatuses } from './statuses.js';
import { keyOf } from './subscriptions.js';
import {
  BadRequest,
  issueId,
  nonEmptyText,
  parseSubscribeList,
  text
} from './validators.js';
import { Workspaces } from './workspaces.js';
import { WRITES, runWrite } from './writes.js';

const log = debug('ws');
/** Far more than the longest text that `bd` can store. */
const MAX_MESSAGE_BYTES = 4 * 1024 * 1024;

/**
 * What one client looks at.
 *
 * @typedef {{
 *   ws: WebSocket,
 *   workspace: Workspace,
 *   subscriptions: Map<string, Subscription>,
 *   last_revision: number
 * }} Connection
 */

/** @type {WeakMap<WebSocket, Connection>} */
const CONNECTIONS = new WeakMap();

let WORKSPACES = new Workspaces(process.cwd());

/**
 * The state of a connection. A new one is on the start workspace.
 *
 * @param {WebSocket} ws
 * @returns {Connection}
 */
function connectionOf(ws) {
  let connection = CONNECTIONS.get(ws);
  if (!connection) {
    connection = {
      ws,
      workspace: WORKSPACES.get(WORKSPACES.start_dir),
      subscriptions: new Map(),
      last_revision: 0
    };
    connection.workspace.join(ws);
    CONNECTIONS.set(ws, connection);
  }
  return connection;
}

/**
 * Drop the lists of a connection and leave its workspace.
 *
 * @param {Connection} connection
 */
function leaveWorkspace(connection) {
  for (const id of connection.subscriptions.keys()) {
    unfollowList(connection, id);
  }
  connection.workspace.leave(connection.ws);
}

/**
 * Stop following a list, also one that is still loading.
 *
 * @param {Connection} connection
 * @param {string} id
 */
function unfollowList({ workspace, subscriptions }, id) {
  const subscription = subscriptions.get(id);
  if (!subscription) {
    return false;
  }
  subscriptions.delete(id);
  workspace.unfollow(subscription);
  return true;
}

/**
 * Follow a list under the id the client picked. It replaces the list the
 * client followed under that id before.
 *
 * @param {Connection} connection
 * @param {Record<string, unknown>} payload
 * @returns {Promise<HandlerResult>}
 */
async function subscribeList(connection, payload) {
  const { id, spec } = parseSubscribeList(payload);
  const { ws, workspace, subscriptions } = connection;
  const key = keyOf(spec);
  /** @type {Subscription} */
  const subscription = {
    id,
    key,
    spec,
    loaded: false,
    push(type, fields) {
      if (ws.readyState !== ws.OPEN) {
        return;
      }
      connection.last_revision += 1;
      const revision = connection.last_revision;
      ws.send(
        JSON.stringify({
          id: `evt-${Date.now()}`,
          ok: true,
          type,
          payload: { type, id, key, revision, ...fields }
        })
      );
    }
  };
  unfollowList(connection, id);
  subscriptions.set(id, subscription);
  const result = await workspace.follow(subscription);
  if (subscriptions.get(id) !== subscription) {
    return { ok: true, value: { id, superseded: true } };
  }
  if (!result.ok) {
    unfollowList(connection, id);
    const { error } = result;
    return {
      ok: false,
      error: { ...error, details: { ...error.details, key } }
    };
  }
  return { ok: true, value: { id, key } };
}

/** @type {MessageHandler} */
function setWorkspace(connection, payload) {
  const next = WORKSPACES.get(nonEmptyText(payload.path, 'path'));
  const changed = next !== connection.workspace;
  if (changed) {
    log('switch from %s to %s', connection.workspace.root_dir, next.root_dir);
    leaveWorkspace(connection);
    next.join(connection.ws);
    connection.workspace = next;
  }
  const { root_dir, db_path } = next;
  return { ok: true, value: { changed, workspace: { root_dir, db_path } } };
}

/** @type {MessageHandler} */
function listWorkspaces({ workspace: { root_dir, db_path } }) {
  const workspaces = getAvailableWorkspaces().map((workspace) => ({
    ...workspace,
    branch: readGitBranch(workspace.path)
  }));
  const current = { root_dir, db_path, branch: readGitBranch(root_dir) };
  return { ok: true, value: { workspaces, current } };
}

/**
 * Pull the label names out of `bd label list-all --json`, which reports each
 * label with its count. Returns them sorted and without duplicates.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
export function labelNames(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  /** @type {Set<string>} */
  const names = new Set();
  for (const it of value) {
    const name =
      typeof it === 'string'
        ? it
        : it && typeof it === 'object'
          ? /** @type {any} */ (it).label
          : undefined;
    if (typeof name === 'string' && name.length > 0) {
      names.add(name);
    }
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

/**
 * Attach a WebSocket server to an existing HTTP server.
 *
 * @param {Server} http_server
 * @param {{ path?: string, heartbeat_ms?: number, refresh_debounce_ms?: number, root_dir?: string, host?: string, watchDb?: WatchDatabase }} [options]
 * @returns {{ wss: WebSocketServer }}
 */
export function attachWsServer(http_server, options = {}) {
  const ws_path = options.path || '/ws';

  WORKSPACES = new Workspaces(options.root_dir || process.cwd(), {
    watchDb: options.watchDb,
    refresh_delay_ms: options.refresh_debounce_ms
  });
  const heartbeat_ms = options.heartbeat_ms ?? 30000;
  const wss = new WebSocketServer({
    server: http_server,
    path: ws_path,
    maxPayload: MAX_MESSAGE_BYTES,
    verifyClient: ({ req }, done) => {
      const { host, origin } = req.headers;
      const refusal =
        refuseHost(host, options.host) || refuseOrigin(origin, host);
      if (refusal) {
        log('refused connection: %s', refusal);
        done(false, 403, refusal);
        return;
      }
      done(true);
    }
  });

  // Heartbeat: track if client answered the last ping
  wss.on('connection', (ws) => {
    log('client connected');
    // @ts-expect-error add marker property
    ws.isAlive = true;

    ws.on('pong', () => {
      // @ts-expect-error marker
      ws.isAlive = true;
    });

    ws.on('message', (data) => {
      void handleMessage(ws, data);
    });

    ws.on('error', (err) => {
      log('client sent a broken message: %s', err.message);
    });

    ws.on('close', () => {
      const connection = CONNECTIONS.get(ws);
      if (connection) {
        leaveWorkspace(connection);
      }
    });
  });

  const interval = setInterval(() => {
    for (const ws of wss.clients) {
      // @ts-expect-error marker
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      // @ts-expect-error marker
      ws.isAlive = false;
      ws.ping();
    }
  }, heartbeat_ms);

  interval.unref?.();

  wss.on('close', () => {
    clearInterval(interval);
  });

  return { wss };
}

/**
 * @typedef {(connection: Connection, payload: Record<string, unknown>) => HandlerResult | Promise<HandlerResult>} MessageHandler
 */

/**
 * The messages that change no issue. The others are in {@link WRITES}.
 *
 * @type {Map<string, MessageHandler>}
 */
const HANDLERS = new Map(
  /** @type {[string, MessageHandler][]} */ ([
    ['ping', () => ({ ok: true, value: { ts: Date.now() } })],
    ['subscribe-list', subscribeList],
    [
      'unsubscribe-list',
      (connection, payload) => {
        const id = text(payload.id, 'id');
        const unsubscribed = unfollowList(connection, id);
        return { ok: true, value: { id, unsubscribed } };
      }
    ],
    ['set-workspace', setWorkspace],
    ['list-workspaces', listWorkspaces],
    [
      'get-comments',
      ({ workspace }, { id }) => workspace.getComments(issueId(id))
    ],
    [
      'list-labels',
      async ({ workspace }) => {
        const args = ['label', 'list-all', '--json'];
        const res = await runBdJson(args, { cwd: workspace.root_dir });
        return res.code === 0
          ? { ok: true, value: labelNames(res.stdoutJson) }
          : bdFailure(res.stderr);
      }
    ],
    [
      'get-statuses',
      async ({ workspace }) => {
        const options = { cwd: workspace.root_dir };
        const custom_statuses = await getCustomStatuses(options);
        return { ok: true, value: { custom_statuses } };
      }
    ],
    [
      'get-capabilities',
      async ({ workspace }) => {
        const bd = await getBdCapabilities({ cwd: workspace.root_dir });
        return 'message' in bd
          ? bdFailure(bd.message)
          : { ok: true, value: bd };
      }
    ],
    ['jira-status', ({ workspace }) => jiraStatus({ cwd: workspace.root_dir })]
  ])
);

/**
 * Do what a request asks for. The workspace is the one the connection is on
 * when the request arrives.
 *
 * @param {Connection} connection
 * @param {RequestEnvelope} req
 * @returns {Promise<HandlerResult>}
 */
async function answer(connection, { type, payload }) {
  const fields = /** @type {Record<string, unknown>} */ (
    payload && typeof payload === 'object' ? payload : {}
  );
  const validate = WRITES.get(type);
  const handle = HANDLERS.get(type);
  try {
    if (validate) {
      return await runWrite(validate, fields, connection.workspace);
    }
    if (handle) {
      return await handle(connection, fields);
    }
  } catch (err) {
    if (err instanceof BadRequest) {
      return {
        ok: false,
        error: { code: 'bad_request', message: err.message }
      };
    }
    console.error('Could not handle %s:', type, err);
    return {
      ok: false,
      error: { code: 'internal_error', message: String(err) }
    };
  }
  return {
    ok: false,
    error: { code: 'unknown_type', message: `Unknown message type: ${type}` }
  };
}

/**
 * Handle an incoming message frame and respond to the same socket.
 *
 * @param {WebSocket} ws
 * @param {RawData} data
 */
export async function handleMessage(ws, data) {
  /** @type {unknown} */
  let json;
  try {
    json = JSON.parse(data.toString());
  } catch {
    const reply = {
      id: 'unknown',
      ok: false,
      type: 'bad-json',
      error: { code: 'bad_json', message: 'Invalid JSON' }
    };
    ws.send(JSON.stringify(reply));
    return;
  }

  if (!isRequest(json)) {
    log('invalid request');
    const reply = {
      id: 'unknown',
      ok: false,
      type: 'bad-request',
      error: { code: 'bad_request', message: 'Invalid request envelope' }
    };
    ws.send(JSON.stringify(reply));
    return;
  }

  const result = await answer(connectionOf(ws), json);
  const reply = result.ok
    ? makeOk(json, result.value)
    : makeError(
        json,
        result.error.code,
        result.error.message,
        result.error.details
      );
  ws.send(JSON.stringify(reply));
}
