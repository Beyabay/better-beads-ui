/**
 * The Jira messages, done by `bd jira`. Pull and push talk to an outside
 * service, so only their own message may run them.
 *
 * @import { HandlerResult } from './results.js'
 * @import { Write } from './writes.js'
 */
import { runBdJson } from './bd.js';
import { bdFailure } from './results.js';
import { BadRequest, issueId } from './validators.js';

/** `bd` calls run one at a time, so a silent Jira must not hold them forever. */
const JIRA_TIMEOUT_MS = 120_000;

/** `bd` splits this value at commas, and pushes every issue when it is empty. */
const ONE_ISSUE_ID = /^[A-Za-z0-9][\w.-]*$/;

/**
 * @param {{ cwd: string }} options
 * @returns {Promise<HandlerResult>}
 */
export async function jiraStatus(options) {
  const res = await runBdJson(['jira', 'status', '--json'], options);
  if (res.code !== 0 || !res.stdoutJson) {
    return bdFailure(res.stderr);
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

export function jiraPull() {
  return syncWithJira(['jira', 'sync', '--pull']);
}

/** @param {Record<string, unknown>} payload */
export function jiraPush(payload) {
  const id = issueId(payload.id);
  if (!ONE_ISSUE_ID.test(id)) {
    throw new BadRequest('id must name one issue');
  }
  return syncWithJira(['jira', 'push', id]);
}

/**
 * @param {string[]} args
 * @returns {Write}
 */
function syncWithJira(args) {
  return {
    args,
    timeout_ms: JIRA_TIMEOUT_MS,
    reply({ stdout, stderr }) {
      const output = stdout.trim();
      const errors = stderr.trim();
      // bd exits with 0 and prints no result when Jira rejects a push.
      if (output === '') {
        return bdFailure(errors || `bd ${args.join(' ')} reported no result`);
      }
      const summary = [output, errors].filter(Boolean).join('\n');
      return { ok: true, value: { summary } };
    }
  };
}
