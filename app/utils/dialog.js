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

/**
 * Tell the styles of a dialog how much of the screen the keyboard of a phone
 * covers. The keyboard lies on top of the page, and would hide the buttons at
 * the bottom of the dialog.
 *
 * @param {HTMLDialogElement} dialog
 */
export function stayAboveKeyboard(dialog) {
  const view = window.visualViewport;
  const fit = () => {
    if (!view || !dialog.open) {
      return;
    }
    const covered = document.documentElement.clientHeight - view.height;
    // Zooming in makes the visible part smaller too.
    const keyboard = view.scale > 1.01 ? 0 : Math.max(0, Math.round(covered));
    dialog.style.setProperty('--keyboard', `${keyboard}px`);
    dialog.style.setProperty(
      '--view-top',
      keyboard > 0 ? `${Math.round(view.offsetTop)}px` : '0px'
    );
    if (keyboard > 0) {
      document.activeElement?.scrollIntoView({ block: 'nearest' });
    }
  };
  view?.addEventListener('resize', fit);
  view?.addEventListener('scroll', fit);
}
