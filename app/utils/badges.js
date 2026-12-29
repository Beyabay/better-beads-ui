import { html, nothing } from 'lit-html';
import { describeDue } from './dates.js';
import { bead, clampPriority, icon, priorityIcon, typeIcon } from './icons.js';
import { ISSUE_TYPES, typeLabel } from './issue-type.js';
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
  const t = String(issue_type || '').toLowerCase();
  const kind = ISSUE_TYPES.includes(t) ? t : 'neutral';
  const label = typeLabel(issue_type) || '—';
  return html`<span
    class="type-badge type-badge--${kind}"
    role="img"
    title="Type: ${issue_type ? label : 'unknown'}"
    aria-label="Issue type: ${issue_type ? label : 'unknown'}"
    >${typeIcon(issue_type)}<span>${label}</span></span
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
    class="priority-badge is-p${clampPriority(priority)}"
    role="img"
    title="Priority: ${label}"
    aria-label="Priority: ${label}"
    >${priorityIcon(priority)}<span>${label}</span></span
  >`;
}

/**
 * A stable hue for a name, so the same label or person always looks the same.
 *
 * @param {string} name
 */
export function hueOf(name) {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + (char.codePointAt(0) || 0)) % 360;
  }
  return hash;
}

/**
 * @param {string} label
 * @param {unknown} [action] - What can be done with the label, after its name.
 */
export function labelChip(label, action = null) {
  return html`<span class="chip chip--label" style="--hue:${hueOf(label)}"
    ><i class="chip__dot"></i>${label}${action}</span
  >`;
}

/**
 * @param {{ due_at?: string | null, status?: string }} issue
 */
export function dueChip(issue) {
  const due = describeDue(issue.due_at, isDoneStatus(issue.status || ''));
  return due
    ? html`<span class="chip chip--due is-${due.urgency}" title="Due date"
        >${icon('calendar')}<span class="visually-hidden">Due </span
        >${due.text}</span
      >`
    : null;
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
    style="--hue:${hueOf(name)}"
    role=${has_name_beside ? 'presentation' : 'img'}
    title=${name}
    aria-hidden=${has_name_beside}
    aria-label=${has_name_beside ? nothing : `Assigned to ${name}`}
    >${initials.toUpperCase()}</span
  >`;
}
