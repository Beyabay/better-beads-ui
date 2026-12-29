import { html } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { priorityLabel, statusBead } from './badges.js';
import { clampPriority, priorityIcon, typeIcon } from './icons.js';
import { ISSUE_TYPES, typeLabel } from './issue-type.js';
import { priority_levels } from './priority.js';
import { isEditableStatus, statusLabel, statusOptions } from './status.js';

/**
 * A native select drawn as a badge: an icon, the value, and an arrow on hover.
 *
 * @param {{ class_name: string, label: string, glyph: unknown, value: string, options: { value: string, text: string, disabled?: boolean }[], onChange: (ev: Event) => void }} props
 */
function badgeSelect({ class_name, label, glyph, value, options, onChange }) {
  return html`<span class="inline-select"
    >${glyph}<select
      class="badge-select ${class_name}"
      aria-label=${label}
      @change=${onChange}
    >
      ${options.map(
        (o) =>
          html`<option
            value=${o.value}
            .selected=${live(o.value === value)}
            ?disabled=${Boolean(o.disabled)}
          >
            ${o.text}
          </option>`
      )}
    </select></span
  >`;
}

/**
 * @param {string | null | undefined} status
 * @param {(ev: Event) => void} onChange
 */
export function statusSelect(status, onChange) {
  const value = String(status || 'open');
  return badgeSelect({
    class_name: `badge--status is-${value}`,
    label: 'Status',
    glyph: statusBead(value),
    value,
    // A status only bd may set, such as `pinned`, is shown but cannot be
    // picked: the server refuses it.
    options: statusOptions(value).map((s) => ({
      value: s,
      text: statusLabel(s),
      disabled: !isEditableStatus(s)
    })),
    onChange
  });
}

/**
 * @param {number | null | undefined} priority
 * @param {(ev: Event) => void} onChange
 */
export function prioritySelect(priority, onChange) {
  const level = clampPriority(priority);
  return badgeSelect({
    class_name: `badge--priority is-p${level}`,
    label: 'Priority',
    glyph: priorityIcon(level),
    value: String(level),
    options: priority_levels.map((_, i) => ({
      value: String(i),
      text: priorityLabel(i)
    })),
    onChange
  });
}

/**
 * @param {string | null | undefined} issue_type
 * @param {(ev: Event) => void} onChange
 */
export function typeSelect(issue_type, onChange) {
  const value = String(issue_type || '');
  const types =
    value && !ISSUE_TYPES.includes(value)
      ? [value, ...ISSUE_TYPES]
      : ISSUE_TYPES;
  return badgeSelect({
    class_name: `badge--type type-badge--${value || 'neutral'}`,
    label: 'Type',
    glyph: typeIcon(value),
    value,
    options: types.map((t) => ({ value: t, text: typeLabel(t) })),
    onChange
  });
}
