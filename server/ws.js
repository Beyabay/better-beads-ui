/**
 * @import { Server } from 'node:http'
 * @import { RawData, WebSocket } from 'ws'
 * @import { MessageType, RequestEnvelope } from '../app/protocol.js'
 * @import { HandlerResult } from './due.js'
 * @import { SubscriptionSpec } from './subscriptions.js'
 * @import { WatchDatabase, Workspace } from './workspaces.js'
 */
import { WebSocketServer } from 'ws';
import {
  SETTABLE_STATUSES,
  isRequest,
  isSettableStatus,
  makeError,
  makeOk
} from '../app/protocol.js';
import { ISSUE_TYPES } from '../app/utils/issue-type.js';
import { refuseHost, refuseOrigin } from './access.js';
import { getBdCapabilities, getGitUserName, runBd, runBdJson } from './bd.js';
import { dueValue, updateDue } from './due.js';
import { readGitBranch } from './git-branch.js';
import { jiraPull, jiraPush, jiraStatus } from './jira.js';
import { fetchListForSubscription } from './list-adapters.js';
import { debug } from './logging.js';
import { getAvailableWorkspaces } from './registry-watcher.js';
import { getCustomStatuses } from './statuses.js';
import { keyOf } from './subscriptions.js';
import { validateSubscribeListPayload } from './validators.js';
import { Workspaces } from './workspaces.js';

const log = debug('ws');

/**
 * Messages that change issues and are handled in a module of their own.
 *
 * @type {Map<string, (payload: unknown, options: { cwd?: string }) => Promise<HandlerResult>>}
 */
const WRITE_HANDLERS = new Map([
  ['update-due', updateDue],
  ['jira-pull', jiraPull],
  ['jira-push', jiraPush]
]);

/**
 * @typedef {{ id: string, updated_at: number, closed_at: number | null } & Record<string, unknown>} SubscriptionIssue
 * @typedef {Awaited<ReturnType<typeof fetchListForSubscription>>} FetchListResult
 */

const DETAIL_CACHE_LIMIT = 500;

/**
 * Debounced refresh scheduling for active list subscriptions.
 * A trailing window coalesces rapid change bursts into a single refresh run.
 */
let REFRESH_DEBOUNCE_MS = 75;

/**
 * Refresh the lists of a workspace once after a mutation: when the watcher
 * reports the change, or after `timeout_ms`. Until then the watcher starts no
 * refresh of its own.
 *
 * @param {Workspace} workspace
 * @param {number} [timeout_ms]
 */
function triggerMutationRefreshOnce(workspace, timeout_ms = 500) {
  workspace.clearCaches();
  if (workspace.mutation_gate) {
    return;
  }
  /** @type {Promise<void>} */
  const change = new Promise((resolve) => {
    workspace.mutation_gate = { resolve };
    setTimeout(resolve, timeout_ms).unref?.();
  });
  void change.then(async () => {
    await refreshAllActiveListSubscriptions(workspace);
    workspace.mutation_gate = null;
  });
}

/**
 * Run refresh for every list somebody follows in a workspace.
 *
 * @param {Workspace} workspace
 */
async function refreshAllActiveListSubscriptions(workspace) {
  workspace.clearCaches();
  await Promise.all(
    workspace.registry
      .activeSpecs()
      .map((spec) => refreshAndPublish(workspace, spec))
  );
}

/**
 * Schedule a coalesced refresh of the lists of a workspace.
 *
 * @param {Workspace} workspace
 */
function scheduleListRefresh(workspace) {
  if (workspace.mutation_gate) {
    workspace.mutation_gate.resolve();
    return;
  }
  if (workspace.refresh_timer) {
    clearTimeout(workspace.refresh_timer);
  }
  workspace.refresh_timer = setTimeout(() => {
    workspace.refresh_timer = null;
    void refreshAllActiveListSubscriptions(workspace);
  }, REFRESH_DEBOUNCE_MS);
  workspace.refresh_timer.unref?.();
}

/**
 * What one client looks at.
 *
 * @typedef {{
 *   workspace: Workspace,
 *   list_subs: Map<string, { key: string, spec: SubscriptionSpec }>,
 *   list_revisions: Map<string, number>
 * }} Connection
 */

/** @type {WeakMap<WebSocket, Connection>} */
const CONNECTIONS = new WeakMap();

let WORKSPACES = openWorkspaces(process.cwd());

/**
 * @param {string} start_dir
 * @param {WatchDatabase} [watchDb]
 */
function openWorkspaces(start_dir, watchDb = () => ({ close() {} })) {
  return new Workspaces(start_dir, (workspace) =>
    watchDb(workspace.root_dir, () => scheduleListRefresh(workspace))
  );
}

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
      workspace: WORKSPACES.get(WORKSPACES.start_dir),
      list_subs: new Map(),
      list_revisions: new Map()
    };
    connection.workspace.join(ws);
    CONNECTIONS.set(ws, connection);
  }
  return connection;
}

/**
 * Drop the lists of a connection and leave its workspace.
 *
 * @param {WebSocket} ws
 * @param {Connection} connection
 */
function leaveWorkspace(ws, { workspace, list_subs }) {
  list_subs.clear();
  workspace.registry.onDisconnect(ws);
  workspace.leave(ws);
}

/**
 * @template T
 * @param {Map<string, T>} cache
 * @param {number} limit
 */
function evictOldestCacheEntry(cache, limit) {
  if (cache.size <= limit) {
    return;
  }
  const oldest_key = cache.keys().next().value;
  if (oldest_key !== undefined) {
    cache.delete(oldest_key);
  }
}

/**
 * @param {Workspace} workspace
 * @param {SubscriptionSpec} spec
 * @param {SubscriptionIssue[]} items
 * @param {number} generation
 */
function populateIssueDetailCache(workspace, spec, items, generation) {
  if (generation !== workspace.cache_generation) {
    return;
  }
  const issue_id = String(spec.params?.id || '').trim();
  if (issue_id.length === 0) {
    return;
  }
  workspace.issue_details.set(issue_id, { items: items.slice() });
  evictOldestCacheEntry(workspace.issue_details, DETAIL_CACHE_LIMIT);
}

/**
 * @param {Workspace} workspace
 * @param {SubscriptionSpec} spec
 * @returns {Promise<FetchListResult>}
 */
async function fetchCachedIssueDetail(workspace, spec) {
  const issue_id = String(spec.params?.id || '').trim();
  if (issue_id.length === 0) {
    return fetchListForSubscription(spec, {
      cwd: workspace.root_dir
    });
  }
  const cached = workspace.issue_details.get(issue_id);
  if (cached) {
    return { ok: true, items: cached.items.slice() };
  }
  const generation = workspace.cache_generation;
  const result = await fetchListForSubscription(spec, {
    cwd: workspace.root_dir
  });
  if (result.ok) {
    populateIssueDetailCache(workspace, spec, result.items, generation);
  }
  return result;
}

/**
 * @param {Workspace} workspace
 * @param {SubscriptionSpec} spec
 * @returns {Promise<FetchListResult>}
 */
function fetchInitialListForSubscription(workspace, spec) {
  if (String(spec.type) === 'issue-detail') {
    return fetchCachedIssueDetail(workspace, spec);
  }
  return fetchListForSubscription(spec, {
    cwd: workspace.root_dir
  });
}

/**
 * Get next monotonically increasing revision for a subscription key on this connection.
 *
 * @param {WebSocket} ws
 * @param {string} key
 */
/**
 * @param {WebSocket} ws
 * @param {string} key
 */
function nextListRevision(ws, key) {
  const m = connectionOf(ws).list_revisions;
  const prev = m.get(key) || 0;
  const next = prev + 1;
  m.set(key, next);
  return next;
}

/**
 * Emit per-subscription envelopes to a specific client id on a socket.
 * Helpers for snapshot / upsert / delete.
 */
/**
 * @param {WebSocket} ws
 * @param {string} client_id
 * @param {string} key
 * @param {Array<Record<string, unknown>>} issues
 */
function emitSubscriptionSnapshot(ws, client_id, key, issues) {
  const revision = nextListRevision(ws, key);
  const payload = {
    type: /** @type {const} */ ('snapshot'),
    id: client_id,
    revision,
    issues
  };
  const msg = JSON.stringify({
    id: `evt-${Date.now()}`,
    ok: true,
    type: /** @type {MessageType} */ ('snapshot'),
    payload
  });
  try {
    ws.send(msg);
  } catch (err) {
    log('emit snapshot send failed key=%s id=%s: %o', key, client_id, err);
  }
}

/**
 * @param {WebSocket} ws
 * @param {string} client_id
 * @param {string} key
 * @param {Record<string, unknown>} issue
 */
function emitSubscriptionUpsert(ws, client_id, key, issue) {
  const revision = nextListRevision(ws, key);
  const payload = {
    type: 'upsert',
    id: client_id,
    revision,
    issue
  };
  const msg = JSON.stringify({
    id: `evt-${Date.now()}`,
    ok: true,
    type: /** @type {MessageType} */ ('upsert'),
    payload
  });
  try {
    ws.send(msg);
  } catch (err) {
    log('emit upsert send failed key=%s id=%s: %o', key, client_id, err);
  }
}

/**
 * @param {WebSocket} ws
 * @param {string} client_id
 * @param {string} key
 * @param {string} issue_id
 */
function emitSubscriptionDelete(ws, client_id, key, issue_id) {
  const revision = nextListRevision(ws, key);
  const payload = {
    type: 'delete',
    id: client_id,
    revision,
    issue_id
  };
  const msg = JSON.stringify({
    id: `evt-${Date.now()}`,
    ok: true,
    type: /** @type {MessageType} */ ('delete'),
    payload
  });
  try {
    ws.send(msg);
  } catch (err) {
    log('emit delete send failed key=%s id=%s: %o', key, client_id, err);
  }
}

/**
 * Tell every subscriber of a list that it could not be refreshed.
 *
 * @param {Workspace} workspace
 * @param {string} key
 * @param {{ code: string, message: string, details?: unknown }} error
 */
function emitListError(workspace, key, error) {
  for (const ws of workspace.registry.get(key)?.subscribers || []) {
    if (ws.readyState !== ws.OPEN) {
      continue;
    }
    for (const [id, sub] of connectionOf(ws).list_subs) {
      if (sub.key === key) {
        ws.send(
          JSON.stringify({
            id: `evt-${Date.now()}`,
            ok: true,
            type: /** @type {MessageType} */ ('list-error'),
            payload: { id, error }
          })
        );
      }
    }
  }
}

// issues-changed removed in v2: detail and lists are pushed via subscriptions

/**
 * Refresh a subscription spec: fetch via adapter, apply to registry and emit
 * per-subscription full-issue envelopes to subscribers. Serialized per key.
 *
 * @param {Workspace} workspace
 * @param {SubscriptionSpec} spec
 */
async function refreshAndPublish(workspace, spec) {
  const { registry } = workspace;
  const key = keyOf(spec);
  await registry.withKeyLock(key, async () => {
    const is_detail = String(spec.type) === 'issue-detail';
    const detail_cache_generation = workspace.cache_generation;
    const res = await fetchListForSubscription(spec, {
      cwd: workspace.root_dir,
      priority: is_detail ? 'interactive' : 'background'
    });
    if (!res.ok) {
      log('refresh failed for %s: %s %o', key, res.error.message, res.error);
      emitListError(workspace, key, res.error);
      return;
    }
    const items = applyClosedIssuesFilter(spec, res.items);
    if (is_detail) {
      populateIssueDetailCache(workspace, spec, items, detail_cache_generation);
    }
    const prev_size = registry.get(key)?.itemsById.size || 0;
    const delta = registry.applyItems(key, items);
    const entry = registry.get(key);
    if (!entry || entry.subscribers.size === 0) {
      return;
    }
    /** @type {Map<string, any>} */
    const by_id = new Map();
    for (const it of items) {
      if (it && typeof it.id === 'string') {
        by_id.set(it.id, it);
      }
    }
    for (const ws of entry.subscribers) {
      if (ws.readyState !== ws.OPEN) continue;
      const subs = connectionOf(ws).list_subs;
      /** @type {string[]} */
      const client_ids = [];
      for (const [cid, v] of subs.entries()) {
        if (v.key === key) client_ids.push(cid);
      }
      if (client_ids.length === 0) continue;
      if (prev_size === 0) {
        for (const cid of client_ids) {
          emitSubscriptionSnapshot(ws, cid, key, items);
        }
        continue;
      }
      for (const cid of client_ids) {
        for (const id of [...delta.added, ...delta.updated]) {
          const issue = by_id.get(id);
          if (issue) {
            emitSubscriptionUpsert(ws, cid, key, issue);
          }
        }
        for (const id of delta.removed) {
          emitSubscriptionDelete(ws, cid, key, id);
        }
      }
    }
  });
}

/**
 * Apply pre-diff filtering for closed-issues lists based on spec.params.since (epoch ms).
 *
 * @param {{ type: string, params?: Record<string, string|number|boolean> }} spec
 * @param {Array<{ id: string, updated_at: number, closed_at: number | null } & Record<string, unknown>>} items
 */
function applyClosedIssuesFilter(spec, items) {
  if (String(spec.type) !== 'closed-issues') {
    return items;
  }
  const p = spec.params || {};
  const since = typeof p.since === 'number' ? p.since : 0;
  if (!Number.isFinite(since) || since <= 0) {
    return items;
  }
  /** @type {typeof items} */
  const out = [];
  for (const it of items) {
    const ca = it.closed_at;
    if (typeof ca === 'number' && Number.isFinite(ca) && ca >= since) {
      out.push(it);
    }
  }
  return out;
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
 * @param {{ path?: string, heartbeat_ms?: number, refresh_debounce_ms?: number, root_dir?: string, host?: string, watchDb?: WatchDatabase }} [options] - Without `watchDb`, only edits made through the server refresh the lists.
 * @returns {{ wss: WebSocketServer }}
 */
export function attachWsServer(http_server, options = {}) {
  const ws_path = options.path || '/ws';

  WORKSPACES = openWorkspaces(
    options.root_dir || process.cwd(),
    options.watchDb
  );
  const heartbeat_ms = options.heartbeat_ms ?? 30000;
  if (typeof options.refresh_debounce_ms === 'number') {
    const n = options.refresh_debounce_ms;
    if (Number.isFinite(n) && n >= 0) {
      REFRESH_DEBOUNCE_MS = n;
    }
  }

  const wss = new WebSocketServer({
    server: http_server,
    path: ws_path,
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
      handleMessage(ws, data).catch((err) => {
        console.error('Could not handle a message:', err);
      });
    });

    ws.on('close', () => {
      const connection = CONNECTIONS.get(ws);
      if (connection) {
        leaveWorkspace(ws, connection);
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
 * Turn a `create-issue` payload into the arguments of one `bd create` call.
 *
 * @param {Record<string, unknown>} payload
 * @returns {{ ok: true, args: string[] } | { ok: false, message: string }}
 */
function parseCreateIssue(payload) {
  const { title, type, priority, labels = [] } = payload;
  if (typeof title !== 'string' || title.length === 0) {
    return { ok: false, message: 'payload requires { title: string, ... }' };
  }
  if (
    type !== undefined &&
    (typeof type !== 'string' || !ISSUE_TYPES.includes(type))
  ) {
    return {
      ok: false,
      message: `Unsupported issue type; expected ${ISSUE_TYPES.join('|')}`
    };
  }
  if (
    !Array.isArray(labels) ||
    !labels.every((label) => typeof label === 'string' && label.trim())
  ) {
    return { ok: false, message: 'labels must be a list of non-empty strings' };
  }
  const args = ['create', '--json', `--title=${title}`];
  if (type) {
    args.push(`--type=${type}`);
  }
  if (typeof priority === 'number' && priority >= 0 && priority <= 4) {
    args.push(`--priority=${priority}`);
  }
  if (labels.length > 0) {
    // bd reads the list as a line of CSV.
    const fields = labels.map((l) => `"${l.trim().replaceAll('"', '""')}"`);
    args.push(`--labels=${fields.join(',')}`);
  }
  for (const name of ['description', 'assignee', 'parent']) {
    const value = payload[name] ?? '';
    if (typeof value !== 'string') {
      return { ok: false, message: `${name} must be a string` };
    }
    if (value) {
      args.push(`--${name}=${value}`);
    }
  }
  const due = dueValue(String(payload.due ?? ''));
  if (due === null) {
    return { ok: false, message: 'due must be a date like 2027-01-31' };
  }
  if (due) {
    args.push(`--due=${due}`);
  }
  return { ok: true, args };
}

/**
 * Whether a request names an issue by an id that `bd` would read as a flag,
 * for example `--db=/another/database`.
 *
 * @param {RequestEnvelope} req
 */
function hasFlagLikeId(req) {
  const payload = /** @type {any} */ (req.payload) || {};
  return [
    payload.id,
    payload.a,
    payload.b,
    payload.view_id,
    payload.params?.id,
    payload.params?.parent
  ].some((id) => typeof id === 'string' && id.trim().startsWith('-'));
}

/**
 * @param {WebSocket} ws
 * @param {RequestEnvelope} req
 * @param {HandlerResult} result
 */
function sendResult(ws, req, result) {
  const reply = result.ok
    ? makeOk(req, result.value)
    : makeError(req, result.code, result.message);
  ws.send(JSON.stringify(reply));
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

  const req = { ...json, payload: json.payload ?? {} };

  const connection = connectionOf(ws);
  const { workspace } = connection;
  const bd_options = { cwd: workspace.root_dir };

  if (hasFlagLikeId(req)) {
    ws.send(
      JSON.stringify(
        makeError(req, 'bad_request', 'An issue id must not start with a dash')
      )
    );
    return;
  }

  // Dispatch known types here as we implement them. For now, only a ping utility.
  if (req.type === /** @type {MessageType} */ ('ping')) {
    ws.send(JSON.stringify(makeOk(req, { ts: Date.now() })));
    return;
  }

  // subscribe-list: payload { id: string, type: string, params?: object }
  if (req.type === 'subscribe-list') {
    const payload_id = /** @type {any} */ (req.payload)?.id || '';
    log('subscribe-list %s', payload_id);
    const validation = validateSubscribeListPayload(
      /** @type {any} */ (req.payload || {})
    );
    if (!validation.ok) {
      ws.send(
        JSON.stringify(makeError(req, validation.code, validation.message))
      );
      return;
    }
    const client_id = validation.id;
    const spec = validation.spec;
    const key = keyOf(spec);

    /**
     * Reply with an error and avoid attaching the subscription when
     * initialization fails.
     *
     * @param {string} code
     * @param {string} message
     * @param {Record<string, unknown>|undefined} details
     */
    const replyWithError = (code, message, details = undefined) => {
      ws.send(JSON.stringify(makeError(req, code, message, details)));
    };

    /** @type {FetchListResult | null} */
    let initial = null;
    try {
      initial = await fetchInitialListForSubscription(workspace, spec);
    } catch (err) {
      log('subscribe-list snapshot error for %s: %o', key, err);
      const message =
        (err && /** @type {any} */ (err).message) || 'Failed to load list';
      replyWithError('bd_error', String(message), { key });
      return;
    }

    if (connection.workspace !== workspace) {
      ws.send(JSON.stringify(makeOk(req, { id: client_id, superseded: true })));
      return;
    }

    if (!initial.ok) {
      log(
        'initial snapshot failed for %s: %s %o',
        key,
        initial.error.message,
        initial.error
      );
      const details = { ...(initial.error.details || {}), key };
      replyWithError(initial.error.code, initial.error.message, details);
      return;
    }

    const { registry } = workspace;
    const { key: attached_key } = registry.attach(spec, ws);
    connection.list_subs.set(client_id, { key: attached_key, spec });

    try {
      await registry.withKeyLock(attached_key, async () => {
        const items = applyClosedIssuesFilter(
          spec,
          initial ? initial.items : []
        );
        void registry.applyItems(attached_key, items);
        emitSubscriptionSnapshot(ws, client_id, attached_key, items);
      });
    } catch (err) {
      log('subscribe-list snapshot error for %s: %o', attached_key, err);
      connection.list_subs.delete(client_id);
      try {
        registry.detach(spec, ws);
      } catch {
        // ignore detach errors
      }
      replyWithError('bd_error', 'Failed to publish snapshot', { key });
      return;
    }

    ws.send(JSON.stringify(makeOk(req, { id: client_id, key: attached_key })));
    return;
  }

  // unsubscribe-list: payload { id: string }
  if (req.type === 'unsubscribe-list') {
    log('unsubscribe-list %s', /** @type {any} */ (req.payload)?.id || '');
    const { id: client_id } = /** @type {any} */ (req.payload || {});
    if (typeof client_id !== 'string' || client_id.length === 0) {
      ws.send(
        JSON.stringify(
          makeError(req, 'bad_request', 'payload.id must be a non-empty string')
        )
      );
      return;
    }
    const sub = connection.list_subs.get(client_id);
    let removed = false;
    if (sub) {
      try {
        removed = workspace.registry.detach(sub.spec, ws);
      } catch {
        removed = false;
      }
      connection.list_subs.delete(client_id);
    }
    ws.send(
      JSON.stringify(
        makeOk(req, {
          id: client_id,
          unsubscribed: removed
        })
      )
    );
    return;
  }

  // Removed: subscribe-updates and subscribe-issues. No-ops in v2.

  // list-issues and epic-status were removed in favor of push-only subscriptions

  // Removed: show-issue. Details flow is push-only via `subscribe-list { type: 'issue-detail' }`.

  // type updates are not exposed via UI; no handler

  const write = WRITE_HANDLERS.get(req.type);
  if (write) {
    workspace.clearCaches();
    const result = await write(req.payload, bd_options);
    sendResult(ws, req, result);
    if (result.ok) {
      triggerMutationRefreshOnce(workspace);
    }
    return;
  }

  if (req.type === 'jira-status') {
    sendResult(ws, req, await jiraStatus(req.payload, bd_options));
    return;
  }

  // update-assignee
  if (req.type === 'update-assignee') {
    const { id, assignee } = /** @type {any} */ (req.payload || {});
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      typeof assignee !== 'string'
    ) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            'payload requires { id: string, assignee: string }'
          )
        )
      );
      return;
    }
    // Pass empty string to clear assignee when requested
    workspace.clearCaches();
    const res = await runBd(['update', id, '--assignee', assignee], bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const shown = await runBdJson(['show', id, '--json'], bd_options);
    if (shown.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', shown.stderr || 'bd failed'))
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, shown.stdoutJson)));
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // update-status
  if (req.type === 'update-status') {
    log('update-status');
    const { id, status } = /** @type {any} */ (req.payload);
    // Only human-settable statuses: `pinned` and `hooked` are bd's to manage.
    // The workspace's custom statuses (bd's `status.custom`) are settable too.
    /** @type {string[]} */
    let custom_names = [];
    if (typeof status === 'string' && !isSettableStatus(status)) {
      const custom = await getCustomStatuses(bd_options);
      custom_names = custom.map((s) => s.name);
    }
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      typeof status !== 'string' ||
      !(isSettableStatus(status) || custom_names.includes(status))
    ) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            `payload requires { id: string, status: ${[
              ...SETTABLE_STATUSES,
              ...custom_names
            ]
              .map((s) => `'${s}'`)
              .join('|')} }`
          )
        )
      );
      return;
    }
    workspace.clearCaches();
    const res = await runBd(['update', id, '--status', status], bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const shown = await runBdJson(['show', id, '--json'], bd_options);
    if (shown.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', shown.stderr || 'bd failed'))
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, shown.stdoutJson)));
    // After mutation, refresh active subscriptions once (watcher or timeout)
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // update-priority
  if (req.type === 'update-priority') {
    log('update-priority');
    const { id, priority } = /** @type {any} */ (req.payload);
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      typeof priority !== 'number' ||
      priority < 0 ||
      priority > 4
    ) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            'payload requires { id: string, priority: 0..4 }'
          )
        )
      );
      return;
    }
    workspace.clearCaches();
    const res = await runBd(
      ['update', id, '--priority', String(priority)],
      bd_options
    );
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const shown = await runBdJson(['show', id, '--json'], bd_options);
    if (shown.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', shown.stderr || 'bd failed'))
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, shown.stdoutJson)));
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // update-type
  if (req.type === 'update-type') {
    log('update-type');
    const { id, type } = /** @type {any} */ (req.payload);
    const allowed = new Set(ISSUE_TYPES);
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      typeof type !== 'string' ||
      !allowed.has(type)
    ) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            `payload requires { id: string, type: ${ISSUE_TYPES.join('|')} }`
          )
        )
      );
      return;
    }
    workspace.clearCaches();
    const res = await runBd(['update', id, '--type', type], bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const shown = await runBdJson(['show', id, '--json'], bd_options);
    if (shown.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', shown.stderr || 'bd failed'))
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, shown.stdoutJson)));
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // edit-text
  if (req.type === 'edit-text') {
    log('edit-text');
    const { id, field, value } = /** @type {any} */ (req.payload);
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      (field !== 'title' &&
        field !== 'description' &&
        field !== 'acceptance' &&
        field !== 'notes' &&
        field !== 'design') ||
      typeof value !== 'string'
    ) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            "payload requires { id: string, field: 'title'|'description'|'acceptance'|'notes'|'design', value: string }"
          )
        )
      );
      return;
    }
    // Map UI fields to bd CLI flags
    // title       → --title
    // description → --description
    // acceptance  → --acceptance-criteria
    // notes       → --notes
    // design      → --design
    const flag =
      field === 'title'
        ? '--title'
        : field === 'description'
          ? '--description'
          : field === 'acceptance'
            ? '--acceptance-criteria'
            : field === 'notes'
              ? '--notes'
              : '--design';
    workspace.clearCaches();
    const res = await runBd(['update', id, flag, value], bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const shown = await runBdJson(['show', id, '--json'], bd_options);
    if (shown.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', shown.stderr || 'bd failed'))
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, shown.stdoutJson)));
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // create-issue
  if (req.type === 'create-issue') {
    log('create-issue');
    const parsed = parseCreateIssue(/** @type {any} */ (req.payload || {}));
    if (!parsed.ok) {
      ws.send(JSON.stringify(makeError(req, 'bad_request', parsed.message)));
      return;
    }
    workspace.clearCaches();
    const res = await runBdJson(parsed.args, bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const { id = '' } = /** @type {any} */ (res.stdoutJson) || {};
    ws.send(JSON.stringify(makeOk(req, { created: true, id })));
    // Refresh active subscriptions once (watcher or timeout)
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // dep-add: payload { a: string, b: string, view_id?: string }
  if (req.type === 'dep-add') {
    const { a, b, view_id } = /** @type {any} */ (req.payload || {});
    if (
      typeof a !== 'string' ||
      a.length === 0 ||
      typeof b !== 'string' ||
      b.length === 0
    ) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            'payload requires { a: string, b: string }'
          )
        )
      );
      return;
    }
    workspace.clearCaches();
    const res = await runBd(['dep', 'add', a, b], bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const id = typeof view_id === 'string' && view_id.length > 0 ? view_id : a;
    const shown = await runBdJson(['show', id, '--json'], bd_options);
    if (shown.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', shown.stderr || 'bd failed'))
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, shown.stdoutJson)));
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // dep-remove: payload { a: string, b: string, view_id?: string }
  if (req.type === 'dep-remove') {
    const { a, b, view_id } = /** @type {any} */ (req.payload || {});
    if (
      typeof a !== 'string' ||
      a.length === 0 ||
      typeof b !== 'string' ||
      b.length === 0
    ) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            'payload requires { a: string, b: string }'
          )
        )
      );
      return;
    }
    workspace.clearCaches();
    const res = await runBd(['dep', 'remove', a, b], bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const id = typeof view_id === 'string' && view_id.length > 0 ? view_id : a;
    const shown = await runBdJson(['show', id, '--json'], bd_options);
    if (shown.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', shown.stderr || 'bd failed'))
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, shown.stdoutJson)));
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // label-add: payload { id: string, label: string }
  if (req.type === 'label-add') {
    const { id, label } = /** @type {any} */ (req.payload || {});
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      typeof label !== 'string' ||
      label.trim().length === 0
    ) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            'payload requires { id: string, label: non-empty string }'
          )
        )
      );
      return;
    }
    workspace.clearCaches();
    const res = await runBd(
      ['label', 'add', id, '--', label.trim()],
      bd_options
    );
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const shown = await runBdJson(['show', id, '--json'], bd_options);
    if (shown.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', shown.stderr || 'bd failed'))
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, shown.stdoutJson)));
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // label-remove: payload { id: string, label: string }
  if (req.type === 'label-remove') {
    const { id, label } = /** @type {any} */ (req.payload || {});
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      typeof label !== 'string' ||
      label.trim().length === 0
    ) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            'payload requires { id: string, label: non-empty string }'
          )
        )
      );
      return;
    }
    workspace.clearCaches();
    const res = await runBd(
      ['label', 'remove', id, '--', label.trim()],
      bd_options
    );
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const shown = await runBdJson(['show', id, '--json'], bd_options);
    if (shown.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', shown.stderr || 'bd failed'))
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, shown.stdoutJson)));
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // get-comments: payload { id: string }
  if (req.type === 'get-comments') {
    const { id } = /** @type {any} */ (req.payload || {});
    if (typeof id !== 'string' || id.length === 0) {
      ws.send(
        JSON.stringify(
          makeError(req, 'bad_request', 'payload requires { id: string }')
        )
      );
      return;
    }
    const cached = workspace.comments.get(id);
    if (cached !== undefined) {
      ws.send(JSON.stringify(makeOk(req, cached)));
      return;
    }
    const generation = workspace.cache_generation;
    const res = await runBdJson(['comments', id, '--json'], bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    const comments = Array.isArray(res.stdoutJson) ? res.stdoutJson : [];
    if (generation === workspace.cache_generation) {
      workspace.comments.set(id, comments.slice());
      evictOldestCacheEntry(workspace.comments, DETAIL_CACHE_LIMIT);
    }
    ws.send(JSON.stringify(makeOk(req, comments)));
    return;
  }

  // add-comment: payload { id: string, text: string }
  if (req.type === 'add-comment') {
    const { id, text } = /** @type {any} */ (req.payload || {});
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      typeof text !== 'string' ||
      text.trim().length === 0
    ) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            'payload requires { id: string, text: non-empty string }'
          )
        )
      );
      return;
    }

    workspace.clearCaches();

    const author = await getGitUserName(bd_options);
    const args = ['comments', 'add', id, '--', text.trim()];
    if (author) {
      args.unshift('--actor', author);
    }

    const res = await runBd(args, bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    workspace.clearCaches();

    // Return updated comments list
    const generation = workspace.cache_generation;
    const comments = await runBdJson(['comments', id, '--json'], bd_options);
    if (comments.code !== 0) {
      ws.send(
        JSON.stringify(
          makeError(req, 'bd_error', comments.stderr || 'bd failed')
        )
      );
      return;
    }
    const comment_list = Array.isArray(comments.stdoutJson)
      ? comments.stdoutJson
      : [];
    if (generation === workspace.cache_generation) {
      workspace.comments.set(id, comment_list.slice());
      evictOldestCacheEntry(workspace.comments, DETAIL_CACHE_LIMIT);
    }
    ws.send(JSON.stringify(makeOk(req, comment_list)));
    return;
  }

  // delete-issue: payload { id: string }
  if (req.type === 'delete-issue') {
    const { id } = /** @type {any} */ (req.payload || {});
    if (typeof id !== 'string' || id.length === 0) {
      ws.send(
        JSON.stringify(
          makeError(req, 'bad_request', 'payload requires { id: string }')
        )
      );
      return;
    }
    workspace.clearCaches();
    const res = await runBd(['delete', id, '--force'], bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(
          makeError(req, 'bd_error', res.stderr || 'bd delete failed')
        )
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, { deleted: true, id })));
    try {
      triggerMutationRefreshOnce(workspace);
    } catch {
      // ignore
    }
    return;
  }

  // list-labels: returns the labels in use in the current workspace, sorted
  if (req.type === 'list-labels') {
    const res = await runBdJson(['label', 'list-all', '--json'], bd_options);
    if (res.code !== 0) {
      ws.send(
        JSON.stringify(makeError(req, 'bd_error', res.stderr || 'bd failed'))
      );
      return;
    }
    ws.send(JSON.stringify(makeOk(req, labelNames(res.stdoutJson))));
    return;
  }

  // list-workspaces: returns all available workspaces from the registry
  if (req.type === 'list-workspaces') {
    log('list-workspaces');
    const workspaces = getAvailableWorkspaces().map((workspace) => ({
      ...workspace,
      branch: readGitBranch(workspace.path)
    }));
    ws.send(
      JSON.stringify(
        makeOk(req, {
          workspaces,
          current: {
            root_dir: workspace.root_dir,
            db_path: workspace.db_path,
            branch: readGitBranch(workspace.root_dir)
          }
        })
      )
    );
    return;
  }

  // get-statuses: the current workspace's custom statuses
  if (req.type === 'get-statuses') {
    log('get-statuses');
    const custom_statuses = await getCustomStatuses(bd_options);
    ws.send(JSON.stringify(makeOk(req, { custom_statuses })));
    return;
  }

  // get-capabilities: the version of the installed bd
  if (req.type === 'get-capabilities') {
    const result = await getBdCapabilities(bd_options);
    ws.send(
      JSON.stringify(
        'message' in result
          ? makeError(req, 'bd_error', result.message)
          : makeOk(req, result)
      )
    );
    return;
  }

  // set-workspace: payload { path: string }
  if (req.type === 'set-workspace') {
    log('set-workspace');
    const { path: workspace_path } = /** @type {any} */ (req.payload || {});
    if (typeof workspace_path !== 'string' || workspace_path.length === 0) {
      ws.send(
        JSON.stringify(
          makeError(
            req,
            'bad_request',
            'payload requires { path: string } (absolute workspace path)'
          )
        )
      );
      return;
    }

    const next = WORKSPACES.get(workspace_path);
    const changed = next !== workspace;
    if (changed) {
      log('switch from %s to %s', workspace.root_dir, next.root_dir);
      leaveWorkspace(ws, connection);
      next.join(ws);
      connection.workspace = next;
    }
    const { root_dir, db_path } = next;
    ws.send(
      JSON.stringify(makeOk(req, { changed, workspace: { root_dir, db_path } }))
    );
    return;
  }

  // Unknown type
  const err = makeError(
    req,
    'unknown_type',
    `Unknown message type: ${req.type}`
  );
  ws.send(JSON.stringify(err));
}
