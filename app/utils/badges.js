import { html, nothing } from 'lit-html';
import { dueWords } from './dates.js';
import { bead, clampPriority } from './icons.js';
import { typeLabel } from './issue-type.js';
import { priority_levels } from './priority.js';
import { isDoneStatus, statusLabel } from './status.js';

/**
 * The bead that stands for a status.
 *
 * @param {string | null | undefined} status
 */
export function statusBead(status) {
  const s = String(status || 'open');
  if (isDoneStatus(s)) {
    return bead('done');
  }
  switch (s) {
    case 'open':
    case 'in_progress':
    case 'blocked':
    case 'deferred':
    case 'pinned':
      return bead(s);
    default:
      return bead('custom');
  }
}

/**
 * @param {string | null | undefined} status
 */
export function statusBadge(status) {
  const s = String(status || 'open');
  const label = statusLabel(s);
  return html`<span
    class="status-badge is-${s}"
    role="img"
    title=${label}
    aria-label="Status: ${label}"
    >${statusBead(s)}<span>${label}</span></span
  >`;
}

/**
 * @param {string | null | undefined} issue_type - Built-in or custom issue type.
 */
export function typeBadge(issue_type) {
  const label = typeLabel(issue_type) || '—';
  return html`<span
    class="type-badge"
    role="img"
    title="Type: ${issue_type ? label : 'unknown'}"
    aria-label="Issue type: ${issue_type ? label : 'unknown'}"
    ><span>${label}</span></span
  >`;
}

/**
 * @param {number | null | undefined} priority
 */
export function priorityLabel(priority) {
  return priority_levels[clampPriority(priority)];
}

/**
 * @param {number | null | undefined} priority
 */
export function priorityBadge(priority) {
  const label = priorityLabel(priority);
  return html`<span
    class="priority-badge"
    role="img"
    title="Priority: ${label}"
    aria-label="Priority: ${label}"
    ><span>${label}</span></span
  >`;
}

/**
 * A label as a quiet word.
 *
 * @param {string} label
 * @param {unknown} [action] - What can be done with the label, after its name.
 */
export function labelChip(label, action = null) {
  return html`<span class="chip chip--label">${label}${action}</span>`;
}

/**
 * The due date as quiet words: `due Jan 18`, or `2 days late`.
 *
 * @param {{ due_at?: string | null, status?: string }} issue
 */
export function dueChip(issue) {
  const words = dueWords(issue.due_at, isDoneStatus(issue.status || ''));
  return words ? html`<span class="chip chip--due">${words}</span>` : null;
}

/**
 * The part of an id two issues of one workspace share, with its dash.
 *
 * @param {string} id
 */
function prefixOf(id) {
  return id.slice(0, id.lastIndexOf('-') + 1);
}

/** More issues than this are counted, not named. */
const MAX_NAMED = 2;

/**
 * What an issue waits for: `waits for sync.2`.
 *
 * @param {string} id
 * @param {readonly string[]} blocker_ids
 * @returns {string | null}
 */
export function waitsForWords(id, blocker_ids) {
  if (blocker_ids.length === 0) {
    return null;
  }
  const prefix = prefixOf(id);
  const names = blocker_ids
    .slice(0, MAX_NAMED)
    .map((it) => (prefixOf(it) === prefix ? it.slice(prefix.length) : it));
  const rest = blocker_ids.length - names.length;
  const last = rest > 0 ? `${rest} more` : names.pop();
  return `waits for ${[names.join(', '), last].filter(Boolean).join(' and ')}`;
}

/**
 * The quiet line: what is there, joined with commas.
 *
 * @param {unknown[]} parts - Text or templates. Empty ones are left out.
 */
export function quietWords(parts) {
  return parts.filter(Boolean).map((it, i) => (i > 0 ? [', ', it] : it));
}

/**
 * The first letters of a person, for places too small for the name.
 *
 * @param {string | undefined} assignee
 * @param {boolean} [has_name_beside] - The name follows, so reading the
 * letters out would repeat it.
 */
export function avatar(assignee, has_name_beside = false) {
  const name = (assignee || '').trim();
  if (!name) {
    return null;
  }
  const words = name.split(/[\s._@/-]+/).filter(Boolean);
  const initials =
    words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2);
  return html`<span
    class="avatar"
    role=${has_name_beside ? 'presentation' : 'img'}
    title=${name}
    aria-hidden=${has_name_beside}
    aria-label=${has_name_beside ? nothing : `Assigned to ${name}`}
    >${initials.toUpperCase()}</span
  >`;
}
