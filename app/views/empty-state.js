import { html } from 'lit-html';

/**
 * Froggor, asleep where there is nothing. He wakes up when a style around him
 * says so. His pixels stay sharp at whole multiples of 38 by 28.
 *
 * @param {number} scale
 */
export function froggor(scale) {
  const picture = (/** @type {string} */ state, /** @type {string} */ file) =>
    html`<img
      class="froggor__${state}"
      src="./${file}"
      width=${38 * scale}
      height=${28 * scale}
      alt=""
      draggable="false"
    />`;
  return html`<span class="froggor">
    ${picture('asleep', 'froggor-asleep.svg')}
    ${picture('awake', 'froggor.svg')}
  </span>`;
}

/**
 * What a view says when it has nothing to show, with the next step.
 *
 * @param {{ title: string, text: string, action?: string, onAction?: () => void }} props
 */
export function emptyState({ title, text, action, onAction }) {
  return html`<div class="empty-state">
    ${froggor(4)}
    <p class="empty-state__title">${title}</p>
    <p class="empty-state__text">${text}</p>
    ${action
      ? html`<button type="button" class="btn primary" @click=${onAction}>
          ${action}
        </button>`
      : null}
  </div>`;
}

/**
 * Quiet bars where titles will be. They only show when the first issues take a
 * while, and they do not move.
 *
 * @param {number} [count]
 */
export function skeletonRows(count = 8) {
  return html`<div class="skeleton" role="status">
    <span class="visually-hidden">Loading issues</span>
    ${Array.from(
      { length: count },
      (_, i) =>
        html`<div class="skeleton__row" style="--w:${50 + ((i * 17) % 40)}%">
          <i></i><i></i>
        </div>`
    )}
  </div>`;
}
