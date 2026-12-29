/**
 * Open a modal dialog. Without support for modal dialogs it still opens, just
 * not on top of an inert page.
 *
 * @param {HTMLDialogElement} dialog
 */
export function openDialog(dialog) {
  if (dialog.open) {
    return;
  }
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

/**
 * @param {HTMLDialogElement} dialog
 */
export function closeDialog(dialog) {
  if (typeof dialog.close === 'function') {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

/**
 * Close a dialog when the page behind it is pressed.
 *
 * @param {HTMLDialogElement} dialog
 * @param {() => void} close
 */
export function closeOnBackdrop(dialog, close) {
  dialog.addEventListener('mousedown', (ev) => {
    if (ev.target === dialog) {
      ev.preventDefault();
      close();
    }
  });
}
