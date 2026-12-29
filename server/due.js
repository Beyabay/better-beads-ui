/**
 * The `update-due` message.
 *
 * @typedef {{ ok: true, value: unknown } | { ok: false, code: 'bad_request' | 'bd_error', message: string }} HandlerResult
 */
import { runBd, runBdJson } from './bd.js';

/**
 * `bd` reads a plain date as midnight where the server runs, which is the day
 * before for a browser further west. 10:00 UTC is the same calendar day from
 * UTC-10 to UTC+13.
 */
const DUE_TIME = 'T10:00:00Z';

/**
 * The value to give `bd update --due` for a picked day.
 *
 * @param {string} due - `YYYY-MM-DD`, or '' to clear.
 * @returns {string | null} Null when `due` names no day of the calendar.
 */
export function dueValue(due) {
  if (due === '') {
    return '';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) {
    return null;
  }
  const at = new Date(`${due}${DUE_TIME}`);
  // `Date` rolls 31 February over into March, and `bd` accepts it too.
  if (Number.isNaN(at.getTime()) || !at.toISOString().startsWith(due)) {
    return null;
  }
  return `${due}${DUE_TIME}`;
}

/**
 * @param {unknown} payload - `{ id: string, due: string }`.
 * @param {{ cwd?: string }} options
 * @returns {Promise<HandlerResult>} The updated issue as `bd show` prints it.
 */
export async function updateDue(payload, options) {
  const { id, due } = /** @type {Record<string, unknown>} */ (payload || {});
  if (typeof id !== 'string' || id.length === 0 || typeof due !== 'string') {
    return {
      ok: false,
      code: 'bad_request',
      message: 'payload requires { id: string, due: string }'
    };
  }
  const value = dueValue(due);
  if (value === null) {
    return {
      ok: false,
      code: 'bad_request',
      message: "due must be a date like 2027-01-31, or '' to clear it"
    };
  }
  const updated = await runBd(['update', id, '--due', value], options);
  if (updated.code !== 0) {
    return {
      ok: false,
      code: 'bd_error',
      message: updated.stderr || 'bd failed'
    };
  }
  const shown = await runBdJson(['show', id, '--json'], options);
  if (shown.code !== 0) {
    return {
      ok: false,
      code: 'bd_error',
      message: shown.stderr || 'bd failed'
    };
  }
  return { ok: true, value: shown.stdoutJson };
}
