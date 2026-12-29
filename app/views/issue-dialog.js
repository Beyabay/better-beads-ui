import { html, render } from 'lit-html';
import {
  closeDialog,
  closeOnBackdrop,
  openDialog,
  stayAboveKeyboard
} from '../utils/dialog.js';
import { icon } from '../utils/icons.js';
import { copyText, issueId } from '../utils/issue-id.js';
import { showToast } from '../utils/toast.js';

/**
 * The panel that shows one issue: a sheet that lies on the page beside the
 * list, and a page of its own on a phone.
 *
 * @param {HTMLElement} mount_element - Container to attach the <dialog> to (e.g., #detail-panel)
 * @param {{
 *   onClose: () => void,
 *   onStep?: (step: 1 | -1) => void,
 *   canStep?: (step: 1 | -1) => boolean,
 *   linkFor?: (id: string) => string
 * }} options - `onStep` goes to the next or the previous issue of the list
 *   behind the panel.
 * @returns {{ open: (id: string) => void, close: () => void, refresh: () => void, getMount: () => HTMLElement }}
 */
export function createIssueDialog(
  mount_element,
  {
    onClose,
    onStep = () => {},
    canStep = () => false,
    linkFor = () => window.location.href
  }
) {
  const dialog = document.createElement('dialog');
  dialog.id = 'issue-dialog';
  dialog.setAttribute('aria-labelledby', 'issue-dialog-title');
  dialog.innerHTML = `
    <div class="issue-dialog__container">
      <header class="issue-dialog__header"></header>
      <div class="issue-dialog__body" id="issue-dialog-body" tabindex="-1"></div>
    </div>
  `;
  mount_element.appendChild(dialog);

  const header = /** @type {HTMLElement} */ (
    dialog.querySelector('.issue-dialog__header')
  );
  const body = /** @type {HTMLElement} */ (
    dialog.querySelector('#issue-dialog-body')
  );
  /** @type {HTMLElement | null} */
  let last_focus = null;
  let open_id = '';

  /**
   * @param {string} id
   */
  function headerTemplate(id) {
    return html`
      <span class="issue-dialog__title" id="issue-dialog-title"
        >${issueId(id)}</span
      >
      <span class="issue-dialog__actions">
        <button
          type="button"
          class="icon-button"
          title="Previous issue (K)"
          aria-label="Previous issue"
          ?disabled=${!canStep(-1)}
          @click=${() => onStep(-1)}
        >
          ${icon('chevron_up')}
        </button>
        <button
          type="button"
          class="icon-button"
          title="Next issue (J)"
          aria-label="Next issue"
          ?disabled=${!canStep(1)}
          @click=${() => onStep(1)}
        >
          ${icon('chevron_down')}
        </button>
        <button
          type="button"
          class="icon-button"
          title="Copy link"
          aria-label="Copy link"
          @click=${(/** @type {Event} */ ev) =>
            onCopyLink(/** @type {HTMLElement} */ (ev.currentTarget), id)}
        >
          ${icon('link')}
        </button>
        <button
          type="button"
          class="icon-button issue-dialog__close"
          title="Close (Esc)"
          aria-label="Close"
          @click=${requestClose}
        >
          ${icon('close')}${icon('chevron_left')}
        </button>
      </span>
    `;
  }

  /**
   * @param {HTMLElement} button
   * @param {string} id
   */
  async function onCopyLink(button, id) {
    if (await copyText(linkFor(id), button)) {
      showToast('Link copied', 'success', 1500);
    } else {
      showToast('The browser did not allow copying', 'error');
    }
  }

  function close() {
    closeDialog(dialog);
    if (last_focus?.isConnected) {
      last_focus.focus();
    }
    last_focus = null;
  }

  function requestClose() {
    close();
    onClose();
  }

  closeOnBackdrop(dialog, requestClose);
  stayAboveKeyboard(dialog);
  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    requestClose();
  });
  dialog.addEventListener('keydown', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    if (
      ev.ctrlKey ||
      ev.metaKey ||
      ev.altKey ||
      target.closest('input, textarea, select')
    ) {
      return;
    }
    const step = ev.key === 'j' ? 1 : ev.key === 'k' ? -1 : null;
    if (step && canStep(step)) {
      ev.preventDefault();
      onStep(step);
    }
  });

  return {
    open(id) {
      const active = document.activeElement;
      if (!dialog.open && active instanceof HTMLElement) {
        last_focus = active;
      }
      open_id = id;
      render(headerTemplate(id), header);
      openDialog(dialog);
      body.scrollTop = 0;
      body.focus({ preventScroll: true });
    },
    close,
    /** Look again whether there is a previous and a next issue. */
    refresh() {
      if (dialog.open) {
        render(headerTemplate(open_id), header);
      }
    },
    getMount() {
      return body;
    }
  };
}
