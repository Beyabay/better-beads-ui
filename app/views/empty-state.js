/**
 * @import { ListSource } from '../data/subscription-issue-stores.js'
 */
import { html } from 'lit-html';
import { didFail } from '../data/subscription-issue-stores.js';
import { froggorPicture } from '../utils/froggor.js';

/**
 * What a view says when it has nothing to show, with the next step.
 *
 * @param {{ title: string, text: string, picture?: string, action?: string, onAction?: () => void }} props
 */
export function emptyState({
  title,
  text,
  picture = 'nothing',
  action,
  onAction
}) {
  return html`<div class="empty-state">
    <img class="froggor" src=${froggorPicture(picture)} alt="" />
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
 * What stands in for a list that is not there: quiet bars while it is on its
 * way, and words when it does not come.
 *
 * @param {ListSource | undefined} issue_stores
 * @param {readonly string[]} client_ids
 * @param {number} [count] - How many bars.
 */
export function missingList(issue_stores, client_ids, count) {
  return client_ids.some((id) => didFail(issue_stores, id))
    ? html`<p class="load-failed">
        This could not be loaded.
        <button
          type="button"
          class="link-button"
          @click=${() => window.location.reload()}
        >
          Reload
        </button>
      </p>`
    : skeletonRows(count);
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
