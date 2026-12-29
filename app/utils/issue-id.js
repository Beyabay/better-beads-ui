import { html } from 'lit-html';

const COPIED_MS = 1200;

/**
 * Copy a text. The Clipboard API exists only on HTTPS and on localhost, so a
 * board opened by the address of a machine uses the older command.
 *
 * @param {string} text
 * @param {HTMLElement} anchor - The control that asked for the copy.
 * @returns {Promise<boolean>} Whether the text is on the clipboard.
 */
export async function copyText(text, anchor) {
  if (typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  const field = document.createElement('textarea');
  field.value = text;
  field.className = 'visually-hidden';
  // An open modal dialog makes the rest of the page inert.
  const container = anchor.closest('dialog[open]') || document.body;
  container.appendChild(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    anchor.focus();
  }
}

/**
 * @param {Event} ev
 */
async function onCopy(ev) {
  ev.preventDefault();
  ev.stopPropagation();
  const button = /** @type {HTMLElement} */ (ev.currentTarget);
  const id = button.dataset.copy || '';
  if (await copyText(id, button)) {
    button.classList.add('is-copied');
    button.setAttribute('aria-label', `Copied ${id}`);
    setTimeout(() => {
      button.classList.remove('is-copied');
      button.setAttribute('aria-label', `Copy issue ID ${id}`);
    }, COPIED_MS);
  }
}

/**
 * Keep Enter and Space on the button away from the row or card around it.
 *
 * @param {KeyboardEvent} ev
 */
function onKeydown(ev) {
  if (ev.key === 'Enter' || ev.key === ' ') {
    ev.stopPropagation();
  }
}

/**
 * An issue id that copies itself when pressed.
 *
 * @param {string} id
 */
export function issueId(id) {
  return html`<button
    type="button"
    class="mono id-copy"
    data-copy=${id}
    title="Copy issue ID"
    aria-label="Copy issue ID ${id}"
    @click=${onCopy}
    @keydown=${onKeydown}
  >
    ${id}
  </button>`;
}
