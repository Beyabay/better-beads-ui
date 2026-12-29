/**
 * The Jira messages, done by `bd jira`. Pull and push talk to an outside
 * service, so only their own message may run them.
 *
 * @import { HandlerResult } from './due.js'
 */
import { runBd, runBdJson } from './bd.js';

/** `bd` calls run one at a time, so a silent Jira must not hold them forever. */
const JIRA_TIMEOUT_MS = 120_000;

/** `bd` splits this value at commas, and pushes every issue when it is empty. */
const ONE_ISSUE_ID = /^[A-Za-z0-9][\w.-]*$/;

/**
 * @param {unknown} _payload
 * @param {{ cwd?: string }} options
 * @returns {Promise<HandlerResult>}
 */
export async function jiraStatus(_payload, options) {
  const res = await runBdJson(['jira', 'status', '--json'], options);
  if (res.code !== 0 || !res.stdoutJson) {
    return { ok: false, code: 'bd_error', message: res.stderr || 'bd failed' };
  }
  const status = /** @type {Record<string, unknown>} */ (res.stdoutJson);
  return {
    ok: true,
    value: {
      configured: status.configured === true,
      last_sync: String(status.last_sync || ''),
      pending_push: Number(status.pending_push) || 0
    }
  };
}

/**
 * @param {unknown} _payload
 * @param {{ cwd?: string }} options
 */
export function jiraPull(_payload, options) {
  return syncWithJira(['jira', 'sync', '--pull'], options);
}

/**
 * @param {unknown} payload - `{ id: string }`.
 * @param {{ cwd?: string }} options
 * @returns {Promise<HandlerResult>}
 */
export async function jiraPush(payload, options) {
  const { id } = /** @type {Record<string, unknown>} */ (payload || {});
  if (typeof id !== 'string' || !ONE_ISSUE_ID.test(id)) {
    return {
      ok: false,
      code: 'bad_request',
      message: 'payload requires { id: string } naming one issue'
    };
  }
  return syncWithJira(['jira', 'push', id], options);
}

/**
 * @param {string[]} args
 * @param {{ cwd?: string }} options
 * @returns {Promise<HandlerResult>}
 */
async function syncWithJira(args, options) {
  const res = await runBd(args, { ...options, timeout_ms: JIRA_TIMEOUT_MS });
  const output = res.stdout.trim();
  const errors = res.stderr.trim();
  // bd exits with 0 and prints no result when Jira rejects a push.
  if (res.code !== 0 || output === '') {
    return {
      ok: false,
      code: 'bd_error',
      message: errors || `bd ${args.join(' ')} reported no result`
    };
  }
  return {
    ok: true,
    value: { summary: [output, errors].filter(Boolean).join('\n') }
  };
}
