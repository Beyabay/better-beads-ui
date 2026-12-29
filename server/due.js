import { BadRequest, text } from './validators.js';

/**
 * `bd` reads a plain date as midnight where the server runs, which is the day
 * before for a browser further west. 10:00 UTC is the same calendar day from
 * UTC-10 to UTC+13.
 */
const DUE_TIME = 'T10:00:00Z';

/**
 * The value to give `bd update --due` for a picked day.
 *
 * @param {unknown} value - `YYYY-MM-DD`, or '' to clear.
 */
export function dueValue(value) {
  const due = text(value, 'due');
  if (due === '') {
    return '';
  }
  const at = new Date(`${due}${DUE_TIME}`);
  // `Date` rolls 31 February over into March, and `bd` accepts it too.
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(due) ||
    Number.isNaN(at.getTime()) ||
    !at.toISOString().startsWith(due)
  ) {
    throw new BadRequest("due must be a date like 2027-01-31, or '' to clear");
  }
  return `${due}${DUE_TIME}`;
}
