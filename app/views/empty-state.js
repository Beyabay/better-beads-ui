import { html } from 'lit-html';

/**
 * What a view says when it has nothing to show, with the next step.
 *
 * @param {{ title: string, text: string, action?: string, onAction?: () => void }} props
 */
export function emptyState({ title, text, action, onAction }) {
  return html`<div class="empty-state">
    <svg
      class="empty-state__thread"
      viewBox="0 0 120 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M0 12h120" />
      <circle cx="36" cy="12" r="7" />
      <circle cx="60" cy="12" r="7" />
      <circle cx="84" cy="12" r="7" />
    </svg>
    <p class="empty-state__title">${title}</p>
    <p class="empty-state__text">${text}</p>
    ${action
      ? html`<button type="button" class="btn" @click=${onAction}>
          ${action}
        </button>`
      : null}
  </div>`;
}

/**
 * Grey bars in the shape of a list, until the first issues arrive.
 *
 * @param {number} [count]
 */
export function skeletonRows(count = 8) {
  return html`<div class="skeleton" role="status">
    <span class="visually-hidden">Loading issues</span>
    ${Array.from(
      { length: count },
      (_, i) =>
        html`<div class="skeleton__row" style="--w:${45 + ((i * 17) % 40)}%">
          <i></i><i></i>
        </div>`
    )}
  </div>`;
}
