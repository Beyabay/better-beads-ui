/**
 * @import { CustomStatus } from '../app/protocol.js'
 * @import { BdPriority } from './bd-queue.js'
 * @import { SubscriptionSpec } from './subscriptions.js'
 */
import { STATUSES } from '../app/protocol.js';
import { inBdTurn } from './bd-queue.js';
import { runBdJson } from './bd.js';
import { debug } from './logging.js';
import { getCustomStatuses } from './statuses.js';

const log = debug('list-adapters');

/**
 * Subscription types whose bd query depends on the workspace's custom
 * statuses.
 */
const CUSTOM_STATUS_AWARE_TYPES = new Set([
  'all-issues',
  'closed-issues',
  'custom-status-issues'
]);

/** How `bd show` says that it has no such issue. */
const NO_ISSUE = /^Issue \S+ not found|no issues? found matching/m;

/**
 * What every `bd list` call starts with. Without `--limit 0` it stops at 50
 * issues.
 */
const FULL_LIST = ['list', '--json', '--tree=false', '--limit', '0'];
/** The same without the long texts of an issue. `bd` offers it for some lists. */
const LIST = [...FULL_LIST, '--brief'];

/**
 * The `bd` arguments that read a followed list.
 *
 * Custom statuses (bd's `status.custom`) are folded into the queries they
 * belong to: a `done` one is finished like `closed`, every other one is an
 * open state. A default `bd list` omits the `frozen` and `done` ones, so when
 * any open custom status exists `all-issues` names every open status
 * explicitly. Returns `null` when the spec selects nothing (a
 * `custom-status-issues` subscription in a workspace without open custom
 * statuses).
 *
 * @param {SubscriptionSpec} spec
 * @param {readonly CustomStatus[]} [custom_statuses]
 * @returns {string[] | null}
 */
export function mapSubscriptionToBdArgs(spec, custom_statuses = []) {
  const { type, params = {} } = spec;
  const open_custom = custom_statuses
    .filter((s) => s.category !== 'done')
    .map((s) => s.name);
  const done_custom = custom_statuses
    .filter((s) => s.category === 'done')
    .map((s) => s.name);
  switch (type) {
    case 'all-issues': {
      const args = params.full ? [...FULL_LIST] : [...LIST];
      if (params.parent) {
        args.push('--parent', String(params.parent));
      }
      if (params.closed) {
        args.push('--all');
      } else if (open_custom.length > 0) {
        const open_built_in = STATUSES.filter((s) => s !== 'closed');
        args.push('--status', [...open_built_in, ...open_custom].join(','));
      }
      return args;
    }
    case 'custom-status-issues': {
      return open_custom.length > 0
        ? [...LIST, '--status', open_custom.join(',')]
        : null;
    }
    case 'epics': {
      return ['epic', 'status', '--json'];
    }
    case 'blocked-issues': {
      return ['blocked', '--json'];
    }
    case 'status-blocked-issues': {
      // `bd blocked` reports only dependency-blocked issues (whose own status
      // is `open`), so issues whose stored status is `blocked` need their own
      // query. The Board's Blocked lane is the union of both.
      return [...LIST, '--status', 'blocked'];
    }
    case 'ready-issues': {
      return ['ready', '--json', '--limit', '0', '--brief'];
    }
    case 'in-progress-issues': {
      return [...LIST, '--status', 'in_progress'];
    }
    case 'closed-issues': {
      const args = [...LIST, '--status', ['closed', ...done_custom].join(',')];
      if (params.since) {
        // bd records no closing time for a custom status.
        args.push(
          done_custom.length > 0 ? '--updated-after' : '--closed-after',
          new Date(Number(params.since)).toISOString()
        );
      }
      return args;
    }
    case 'issue-detail': {
      return ['show', String(params.id), '--json', '--include-dependents'];
    }
    default: {
      throw new Error(`Unknown list type: ${type}`);
    }
  }
}

/**
 * Normalize bd list output to minimal Issue shape used by the registry.
 * - Ensures `id` is a string.
 * - Coerces timestamps to numbers.
 * - `closed_at` defaults to null when missing or invalid.
 *
 * @param {unknown} value
 * @returns {Array<{ id: string, created_at: number, updated_at: number, closed_at: number | null } & Record<string, unknown>>}
 */
export function normalizeIssueList(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  /** @type {Array<{ id: string, created_at: number, updated_at: number, closed_at: number | null } & Record<string, unknown>>} */
  const out = [];
  for (const it of value) {
    const id = String(it.id ?? '');
    if (id.length === 0) {
      continue;
    }
    const created_at = parseTimestamp(/** @type {any} */ (it).created_at);
    const updated_at = parseTimestamp(it.updated_at);
    const closed_raw = it.closed_at;
    /** @type {number | null} */
    let closed_at = null;
    if (closed_raw !== undefined && closed_raw !== null) {
      const n = parseTimestamp(closed_raw);
      closed_at = Number.isFinite(n) ? n : null;
    }
    out.push({
      ...it,
      id,
      created_at: Number.isFinite(created_at) ? created_at : 0,
      updated_at: Number.isFinite(updated_at) ? updated_at : 0,
      closed_at
    });
  }
  return out;
}

/**
 * @typedef {Object} FetchListResultSuccess
 * @property {true} ok
 * @property {Array<{ id: string, updated_at: number, closed_at: number | null } & Record<string, unknown>>} items
 */

/**
 * @typedef {Object} FetchListResultFailure
 * @property {false} ok
 * @property {{ code: string, message: string, details?: Record<string, unknown> }} error
 */

/** @typedef {FetchListResultSuccess | FetchListResultFailure} FetchListResult */

/**
 * Execute the mapped `bd` command for a subscription spec and return normalized items.
 * Errors do not throw; they are surfaced as a structured object.
 *
 * @param {SubscriptionSpec} spec
 * @param {{ cwd?: string, priority?: BdPriority }} [options] - Optional bd command settings
 * @returns {Promise<FetchListResult>}
 */
export function fetchListForSubscription(spec, options = {}) {
  return inBdTurn(() => fetchList(spec, options), options.priority);
}

/**
 * @param {SubscriptionSpec} spec
 * @param {{ cwd?: string, priority?: BdPriority }} options
 * @returns {Promise<FetchListResult>}
 */
async function fetchList(spec, options) {
  /** @type {readonly CustomStatus[]} */
  let custom_statuses = [];
  if (CUSTOM_STATUS_AWARE_TYPES.has(String(spec.type))) {
    custom_statuses = await getCustomStatuses({ cwd: options.cwd });
  }
  const args = mapSubscriptionToBdArgs(spec, custom_statuses);
  if (args === null) {
    return { ok: true, items: [] };
  }

  try {
    const res = await runBdJson(args, {
      cwd: options.cwd,
      priority: options.priority
    });
    if (!res || res.code !== 0 || !('stdoutJson' in res)) {
      log(
        'bd failed for %o (args=%o) code=%s stderr=%s',
        spec,
        args,
        res?.code,
        res?.stderr || ''
      );
      const stderr = String(res?.stderr || 'bd failed');
      const is_gone = spec.type === 'issue-detail' && NO_ISSUE.test(stderr);
      return {
        ok: false,
        error: {
          code: is_gone ? 'not_found' : 'bd_error',
          message: stderr,
          details: { exit_code: res?.code ?? -1 }
        }
      };
    }
    // bd show may return a single object; normalize to an array first
    let raw = Array.isArray(res.stdoutJson)
      ? res.stdoutJson
      : res.stdoutJson && typeof res.stdoutJson === 'object'
        ? [res.stdoutJson]
        : [];

    // Special-case mapping for `epics`: current bd output nests the epic under
    // an `epic` key and exposes counters at the top level. Flatten so that
    // each entry has a top-level `id` and core fields expected by the registry.
    if (String(spec.type) === 'epics') {
      raw = raw.map((it) => {
        if (it?.epic) {
          const { epic, ...counters } = it;
          return {
            ...epic,
            ...counters,
            issue_type: epic.issue_type || 'epic',
            labels: Array.isArray(epic.labels) ? epic.labels : []
          };
        }
        return it;
      });
      raw = raw.filter((it) => {
        if (!it || typeof it !== 'object') {
          return false;
        }
        const status =
          typeof (/** @type {any} */ (it).status) === 'string'
            ? /** @type {any} */ (it).status
            : '';
        if (status === 'tombstone') {
          return false;
        }
        const deleted_at = /** @type {any} */ (it).deleted_at;
        if (deleted_at !== undefined && deleted_at !== null) {
          return false;
        }
        return true;
      });
    }

    const items = applyClosedIssuesFilter(spec, normalizeIssueList(raw));
    return { ok: true, items };
  } catch (err) {
    log('bd invocation failed for %o (args=%o): %o', spec, args, err);
    return {
      ok: false,
      error: {
        code: 'bd_error',
        message:
          (err && /** @type {any} */ (err).message) || 'bd invocation failed'
      }
    };
  }
}

/**
 * Keep the issues finished since `params.since` (epoch ms). An issue with a
 * custom status has no `closed_at`, so its last update counts.
 *
 * @param {SubscriptionSpec} spec
 * @param {FetchListResultSuccess['items']} items
 */
function applyClosedIssuesFilter(spec, items) {
  const since = Number(spec.params?.since);
  if (spec.type !== 'closed-issues' || !(since > 0)) {
    return items;
  }
  return items.filter(
    ({ closed_at, updated_at }) => (closed_at ?? updated_at) >= since
  );
}

/**
 * Parse a bd timestamp string to epoch ms using Date.parse.
 * Falls back to numeric coercion when parsing fails.
 *
 * @param {unknown} v
 * @returns {number}
 */
function parseTimestamp(v) {
  if (typeof v === 'string') {
    const ms = Date.parse(v);
    if (Number.isFinite(ms)) {
      return ms;
    }
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : 0;
  }
  return 0;
}
