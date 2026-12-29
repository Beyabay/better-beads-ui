/**
 * @typedef {{ ctrl?: boolean, everywhere?: boolean, run: () => void }} Shortcut
 */

/**
 * Run a command when its key is pressed. Unless it works everywhere, a key is
 * left alone while somebody types, and while a dialog is open.
 *
 * @param {Record<string, Shortcut>} shortcuts - By key, in lower case.
 */
export function listenForShortcuts(shortcuts) {
  window.addEventListener('keydown', (ev) => {
    const shortcut = shortcuts[ev.key?.toLowerCase()];
    const has_ctrl = ev.ctrlKey || ev.metaKey;
    if (
      !shortcut ||
      ev.defaultPrevented ||
      ev.altKey ||
      has_ctrl !== Boolean(shortcut.ctrl)
    ) {
      return;
    }
    const target = ev.target instanceof Element ? ev.target : null;
    const is_busy =
      target?.closest('input, textarea, select, [contenteditable="true"]') ||
      document.querySelector('dialog[open]');
    if (is_busy && !shortcut.everywhere) {
      return;
    }
    ev.preventDefault();
    shortcut.run();
  });
}
