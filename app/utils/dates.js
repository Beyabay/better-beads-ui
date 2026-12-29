const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Dates arrive as epoch milliseconds or as ISO strings, depending on the field.
 *
 * @typedef {number | string | null | undefined} DateValue
 */

/**
 * @param {DateValue} value
 * @returns {Date | null}
 */
function toDate(value) {
  if (value === null || value === undefined || value === '' || value === 0) {
    return null;
  }
  const date = new Date(value);
  // Go writes a date that was never set as the year 1.
  return date.getFullYear() > 1 ? date : null;
}

/**
 * Format a date and time for the details of an issue.
 *
 * @param {DateValue} value
 * @returns {string} Local date and time, or '' when the value is missing.
 */
export function formatDateValue(value) {
  return (
    toDate(value)?.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }) ?? ''
  );
}

/**
 * How long ago something happened, short enough for a table cell.
 *
 * @param {DateValue} value
 * @param {number} [now]
 * @returns {string} For example `now`, `5m`, `3h`, `2d`, or a date after 30 days.
 */
export function timeAgo(value, now = Date.now()) {
  const date = toDate(value);
  if (!date) {
    return '';
  }
  const minutes = Math.floor((now - date.getTime()) / 60_000);
  if (minutes < 1) {
    return 'now';
  }
  if (minutes < 60) {
    return `${minutes}m`;
  }
  if (minutes < 24 * 60) {
    return `${Math.floor(minutes / 60)}h`;
  }
  const days = Math.floor(minutes / (24 * 60));
  if (days <= 30) {
    return `${days}d`;
  }
  return formatDay(date, now);
}

/**
 * @param {Date} date
 * @param {number} now
 */
function formatDay(date, now) {
  const is_this_year = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(is_this_year ? {} : { year: 'numeric' })
  });
}

/**
 * @param {Date} date
 */
function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * @param {Date} date
 * @param {number} now
 */
function daysUntil(date, now) {
  const ms = startOfDay(date).getTime() - startOfDay(new Date(now)).getTime();
  return Math.round(ms / DAY_MS);
}

/**
 * The due date of an issue in words, and how urgent it is.
 *
 * @param {DateValue} value
 * @param {boolean} is_done - Finished work is never late.
 * @param {number} [now]
 * @returns {{ text: string, urgency: 'late' | 'soon' | 'later' } | null}
 */
export function describeDue(value, is_done, now = Date.now()) {
  const date = toDate(value);
  if (!date) {
    return null;
  }
  const days = daysUntil(date, now);
  const names = new Map([
    [-1, 'Yesterday'],
    [0, 'Today'],
    [1, 'Tomorrow']
  ]);
  const text = names.get(days) ?? formatDay(date, now);
  if (is_done) {
    return { text, urgency: 'later' };
  }
  if (days < 0) {
    return { text, urgency: 'late' };
  }
  return { text, urgency: days <= 1 ? 'soon' : 'later' };
}

/**
 * A day without a comma, because it stands in a line of words with commas.
 *
 * @param {Date} date
 * @param {number} now
 */
function dayInWords(date, now) {
  const is_near = Math.abs(date.getTime() - now) < 300 * DAY_MS;
  return date.toLocaleDateString(undefined, {
    month: 'short',
    ...(is_near ? { day: 'numeric' } : { year: 'numeric' })
  });
}

/**
 * When an issue is due, for a line of words.
 *
 * @param {DateValue} value
 * @param {boolean} is_done - Finished work is never late.
 * @param {number} [now]
 * @returns {string} For example `due Jan 18`, `due today` or `2 days late`.
 */
export function dueWords(value, is_done, now = Date.now()) {
  const date = toDate(value);
  if (!date) {
    return '';
  }
  const days = daysUntil(date, now);
  if (days < 0 && !is_done) {
    return days === -1 ? '1 day late' : `${-days} days late`;
  }
  if (days === 0) {
    return 'due today';
  }
  return `due ${days === 1 ? 'tomorrow' : dayInWords(date, now)}`;
}

/**
 * How long ago something happened, for a line of words.
 *
 * @param {DateValue} value
 * @param {number} [now]
 * @returns {string} For example `just now`, `3h ago` or `Nov 29`.
 */
export function agoWords(value, now = Date.now()) {
  const date = toDate(value);
  if (!date) {
    return '';
  }
  if (now - date.getTime() > 30 * DAY_MS) {
    return dayInWords(date, now);
  }
  const ago = timeAgo(value, now);
  return ago === 'now' ? 'just now' : `${ago} ago`;
}

/**
 * The local day of a date, as a date input wants it.
 *
 * @param {DateValue} value
 * @returns {string} `YYYY-MM-DD`, or '' when the value is missing.
 */
export function toDateInput(value) {
  const date = toDate(value);
  if (!date) {
    return '';
  }
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The start of the day some days ago.
 *
 * @param {number} days
 * @param {Date} [now]
 * @returns {number}
 */
export function daysAgo(days, now = new Date()) {
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - days
  ).getTime();
}
