import { html, svg } from 'lit-html';

/** Paths on a 16 by 16 grid, drawn with a 1.5 stroke. */
const PATHS = {
  search: svg`<circle cx="7" cy="7" r="4.25" /><path d="m10.25 10.25 3.25 3.25" />`,
  plus: svg`<path d="M8 3v10M3 8h10" />`,
  close: svg`<path d="m4 4 8 8M12 4l-8 8" />`,
  check: svg`<path d="m3.5 8.5 3 3 6-7" />`,
  sun: svg`<circle cx="8" cy="8" r="2.75" /><path d="M8 1.5v1.25M8 13.25v1.25M1.5 8h1.25M13.25 8h1.25M3.4 3.4l.9.9M11.7 11.7l.9.9M12.6 3.4l-.9.9M4.3 11.7l-.9.9" />`,
  moon: svg`<path d="M13 9.6A5.5 5.5 0 0 1 6.4 3a5.5 5.5 0 1 0 6.6 6.6Z" />`,
  sliders: svg`<path d="M2.5 5h5M11.5 5h2M2.5 11h2M8.5 11h5" /><circle cx="9.5" cy="5" r="1.75" /><circle cx="6.5" cy="11" r="1.75" />`,
  list: svg`<path d="M5.5 4h8M5.5 8h8M5.5 12h8" /><path d="M2.5 4h.01M2.5 8h.01M2.5 12h.01" stroke-width="2.25" />`,
  board: svg`<rect x="2.5" y="2.75" width="3" height="10.5" rx="1" /><rect x="6.5" y="2.75" width="3" height="7" rx="1" /><rect x="10.5" y="2.75" width="3" height="8.75" rx="1" />`,
  epics: svg`<path d="M1 8h1.5M6 8h.5M9.5 8h.5M13.5 8H15" /><circle cx="4.25" cy="8" r="1.75" /><circle cx="8" cy="8" r="1.75" fill="currentColor" /><circle cx="11.75" cy="8" r="1.75" />`,
  chevron_down: svg`<path d="m4 6 4 4 4-4" />`,
  chevron_up: svg`<path d="m4 10 4-4 4 4" />`,
  chevron_right: svg`<path d="m6 4 4 4-4 4" />`,
  chevron_left: svg`<path d="m10 4-4 4 4 4" />`,
  arrow_up: svg`<path d="M8 13V3.5M4.5 7 8 3.5 11.5 7" />`,
  arrow_down: svg`<path d="M8 3v9.5M4.5 9 8 12.5 11.5 9" />`,
  more: svg`<path d="M3.25 8h.01M8 8h.01M12.75 8h.01" stroke-width="2.25" />`,
  move: svg`<path d="M2.5 5.5h9M9 3l2.5 2.5L9 8M13.5 10.5h-9M7 8l-2.5 2.5L7 13" />`,
  link: svg`<path d="M6.75 9.25a2.5 2.5 0 0 0 3.6.1l2.1-2.1a2.5 2.5 0 0 0-3.55-3.55l-.9.9" /><path d="M9.25 6.75a2.5 2.5 0 0 0-3.6-.1l-2.1 2.1A2.5 2.5 0 0 0 7.1 12.3l.9-.9" />`,
  trash: svg`<path d="M2.75 4.25h10.5M6 4.25V2.75h4v1.5M4 4.25l.6 9h6.8l.6-9M6.75 7v3.5M9.25 7v3.5" />`,
  calendar: svg`<rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M2.5 6.75h11M5.5 2v2.5M10.5 2v2.5" />`,
  comment: svg`<path d="M2.5 4.5a1.5 1.5 0 0 1 1.5-1.5h8a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 12 11H7l-3 2.5V11a1.5 1.5 0 0 1-1.5-1.5Z" />`,
  lock: svg`<rect x="3.5" y="7" width="9" height="6.5" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />`,
  branch: svg`<circle cx="4.5" cy="3.75" r="1.5" /><circle cx="4.5" cy="12.25" r="1.5" /><circle cx="11.5" cy="5.25" r="1.5" /><path d="M4.5 5.25v5.5M11.5 6.75c0 2.5-4.5 1.75-7 3" />`,
  edit: svg`<path d="m3 13 .6-2.8 7-7a1.2 1.2 0 0 1 1.7 0l.5.5a1.2 1.2 0 0 1 0 1.7l-7 7Z" />`,
  sync: svg`<path d="M13 6.5A5.25 5.25 0 0 0 3.6 5M3 2.75V5.5h2.75M3 9.5A5.25 5.25 0 0 0 12.4 11M13 13.25V10.5h-2.75" />`,
  keyboard: svg`<rect x="1.75" y="4" width="12.5" height="8" rx="1.5" /><path d="M4.25 6.75h.01M6.75 6.75h.01M9.25 6.75h.01M11.75 6.75h.01M5.5 9.5h5" />`,

  type_bug: svg`<rect x="5" y="5.25" width="6" height="7.75" rx="3" /><path d="M6 5.25a2 2 0 0 1 4 0M5 8.5H2.5M13.5 8.5H11M5.2 6.4 3.25 4.75M10.8 6.4l1.95-1.65M5.3 11l-1.8 1.75M10.7 11l1.8 1.75" />`,
  type_feature: svg`<path d="M8 2.25 9.7 6.3l4.05 1.7-4.05 1.7L8 13.75 6.3 9.7 2.25 8 6.3 6.3Z" />`,
  type_task: svg`<rect x="2.75" y="2.75" width="10.5" height="10.5" rx="2.5" /><path d="m5.5 8.2 1.8 1.8 3.3-3.8" />`,
  type_epic: svg`<path d="M3.5 12.5C3.5 6.5 12.5 9.5 12.5 3.5" /><circle cx="3.5" cy="12.25" r="1.75" fill="currentColor" /><circle cx="8" cy="8" r="1.75" fill="currentColor" /><circle cx="12.5" cy="3.75" r="1.75" fill="currentColor" />`,
  type_chore: svg`<path d="M10 2.75a3.25 3.25 0 0 0-3 4.5l-4 4 1.75 1.75 4-4a3.25 3.25 0 0 0 4.4-3.9L11 7.25 8.75 5Z" />`,
  type_decision: svg`<path d="M8 13.5V8.5M8 8.5 3.5 4M8 8.5 12.5 4M3.5 6.75V4h2.75M12.5 6.75V4H9.75" />`,
  type_spike: svg`<path d="M9 1.75 3.75 9H8l-1 5.25L12.25 7H8Z" />`,
  type_story: svg`<path d="M8 4.5C6.5 3.25 4.5 3 2.5 3.25V12c2-.25 4 0 5.5 1.25C9.5 12 11.5 11.75 13.5 12V3.25C11.5 3 9.5 3.25 8 4.5ZM8 4.5v8.75" />`,
  type_milestone: svg`<path d="M4 14V2.5M4 3.25h8.25L10.5 6l1.75 2.75H4" />`,
  type_neutral: svg`<circle cx="8" cy="8" r="4.5" />`
};

/**
 * An icon that takes the text colour around it. It is hidden from screen
 * readers, so the control that holds it needs a name of its own.
 *
 * @param {keyof typeof PATHS} name
 * @param {string} [class_name]
 */
export function icon(name, class_name = '') {
  return html`<svg
    class="icon ${class_name}"
    viewBox="0 0 16 16"
    aria-hidden="true"
    focusable="false"
  >
    ${PATHS[name]}
  </svg>`;
}

/**
 * The icon of an issue type; custom types get the neutral one.
 *
 * @param {string | null | undefined} issue_type
 */
export function typeIcon(issue_type) {
  const name = `type_${String(issue_type || '').toLowerCase()}`;
  const known = name in PATHS ? name : 'type_neutral';
  return icon(
    /** @type {keyof typeof PATHS} */ (known),
    `type-icon ${known.replace('_', '-icon--')}`
  );
}

/**
 * Priority as four rising bars. Critical is a solid mark, because it has to
 * stand out in a long list.
 *
 * @param {number | null | undefined} priority - 0 (critical) to 4 (backlog).
 */
export function priorityIcon(priority) {
  const level = clampPriority(priority);
  if (level === 0) {
    return html`<svg
      class="icon priority-icon is-p0"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="1.5"
        y="1.5"
        width="13"
        height="13"
        rx="3.5"
        fill="currentColor"
        stroke="none"
      />
      <path d="M8 4.5v4M8 11.25h.01" class="priority-icon__mark" />
    </svg>`;
  }
  return html`<svg
    class="icon priority-icon is-p${level}"
    viewBox="0 0 16 16"
    aria-hidden="true"
    focusable="false"
  >
    ${[0, 1, 2].map(
      (i) =>
        svg`<rect x=${2 + i * 4.5} y=${9.5 - i * 3.25} width="3" height=${4 + i * 3.25} rx="1" stroke="none" fill="currentColor" opacity=${i < 4 - level ? 1 : 0.25} />`
    )}
  </svg>`;
}

/**
 * @param {number | null | undefined} priority
 */
export function clampPriority(priority) {
  const p = typeof priority === 'number' ? priority : 2;
  return Math.max(0, Math.min(4, p));
}

/**
 * A status as a bead with a hole, like the mouth of Froggor. The hole is open
 * while the work is, and fills up until the issue is done. The shape carries
 * the state, so it reads without colour.
 *
 * @param {'open' | 'in_progress' | 'blocked' | 'deferred' | 'done' | 'pinned' | 'custom'} kind
 */
export function bead(kind) {
  const ring = svg`<circle cx="8" cy="8" r="4.75" />`;
  const shape = {
    open: ring,
    in_progress: svg`${ring}<path d="M4.75 8.25h6.5a3.25 3.25 0 0 1-6.5 0Z" fill="currentColor" stroke="none" />`,
    blocked: svg`${ring}<path d="M4.75 8h6.5" stroke-width="2.25" />`,
    deferred: svg`<circle cx="8" cy="8" r="4.75" stroke-dasharray="3 1.97" stroke-linecap="butt" />`,
    done: svg`<circle cx="8" cy="8" r="6.25" fill="currentColor" stroke="none" /><path d="m5.5 8.25 1.75 1.75 3.25-3.75" class="bead__mark" />`,
    pinned: svg`${ring}<circle cx="8" cy="8" r="1.25" fill="currentColor" stroke="none" />`,
    custom: svg`${ring}<path d="M8 4.75a3.25 3.25 0 0 1 0 6.5Z" fill="currentColor" stroke="none" />`
  }[kind];
  return html`<svg
    class="icon bead bead--${kind}"
    viewBox="0 0 16 16"
    aria-hidden="true"
    focusable="false"
  >
    ${shape}
  </svg>`;
}
