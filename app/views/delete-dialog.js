import { html, render } from 'lit-html';
import { closeDialog, openDialog } from '../utils/dialog.js';

/**
 * Ask before an issue is deleted.
 *
 * @param {(id: string) => Promise<void>} onConfirm
 */
export function createDeleteDialog(onConfirm) {
  const dialog = document.createElement('dialog');
  dialog.id = 'delete-confirm-dialog';
  dialog.setAttribute('role', 'alertdialog');
  dialog.setAttribute('aria-labelledby', 'delete-confirm-title');
  dialog.setAttribute('aria-describedby', 'delete-confirm-message');

  return {
    /**
     * @param {string} id
     * @param {string} title
     */
    open(id, title) {
      document.body.appendChild(dialog);
      render(
        html`<div class="delete-confirm">
          <h2 class="delete-confirm__title" id="delete-confirm-title">
            Delete this issue?
          </h2>
          <p class="delete-confirm__message" id="delete-confirm-message">
            <strong>${id}</strong>, <strong>${title || '(no title)'}</strong>,
            will be gone for everyone. You cannot undo this.
          </p>
          <div class="delete-confirm__actions">
            <button
              type="button"
              class="btn"
              id="delete-cancel-btn"
              @click=${() => closeDialog(dialog)}
            >
              Keep it
            </button>
            <button
              type="button"
              class="btn danger"
              id="delete-confirm-btn"
              @click=${() => {
                closeDialog(dialog);
                void onConfirm(id);
              }}
            >
              Delete
            </button>
          </div>
        </div>`,
        dialog
      );
      openDialog(dialog);
      /** @type {HTMLElement | null} */ (
        dialog.querySelector('#delete-cancel-btn')
      )?.focus();
    },
    destroy() {
      dialog.remove();
    }
  };
}
