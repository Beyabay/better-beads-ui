import { html, render } from 'lit-html';
import { closeDialog, closeOnBackdrop, openDialog } from '../utils/dialog.js';
import { icon } from '../utils/icons.js';

/** @type {readonly { keys: string[], text: string }[]} */
const SHORTCUTS = [
  { keys: ['Ctrl K', '/'], text: 'Search issues and commands' },
  { keys: ['C'], text: 'New issue' },
  { keys: ['1', '2', '3'], text: 'Issues, Board, Epics' },
  { keys: ['F'], text: 'Filter this view' },
  { keys: ['J', 'K'], text: 'Next and previous issue' },
  { keys: ['Enter'], text: 'Open the issue' },
  { keys: ['Esc'], text: 'Close' },
  { keys: ['T'], text: 'Light or dark' },
  { keys: ['?'], text: 'This list' }
];

/**
 * @param {HTMLElement} mount_element
 */
export function createShortcutsDialog(mount_element) {
  const dialog = document.createElement('dialog');
  dialog.id = 'shortcuts-dialog';
  dialog.setAttribute('aria-labelledby', 'shortcuts-title');
  mount_element.appendChild(dialog);
  const close = () => closeDialog(dialog);
  closeOnBackdrop(dialog, close);

  return {
    open() {
      render(
        html`<header class="shortcuts__header">
            <h2 id="shortcuts-title">Keyboard shortcuts</h2>
            <button
              type="button"
              class="icon-button"
              aria-label="Close"
              @click=${close}
            >
              ${icon('close')}
            </button>
          </header>
          <dl class="shortcuts">
            ${SHORTCUTS.map(
              ({ keys, text }) =>
                html`<div>
                  <dt>${text}</dt>
                  <dd>${keys.map((key) => html`<kbd>${key}</kbd>`)}</dd>
                </div>`
            )}
          </dl>`,
        dialog
      );
      openDialog(dialog);
    }
  };
}
